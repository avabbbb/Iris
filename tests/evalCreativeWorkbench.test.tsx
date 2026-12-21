// 评测工作台 → 生成：每个产物旁边列出脚本测量的检查（实测值写在条目后面），两两比较分「中立 / 按 Iris 风格」，
// 理由可标「口味 / 手艺」。措辞是「检查」，没有 1–5 分、没有总分。测试里的图是现写的 1×1 PNG，不放真实媒体。
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createServer, type Server } from 'node:http';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { EvalReviewWorkbench } from '../components/evalReview/EvalReviewWorkbench';
import { createBrowserClient } from '../components/evalReview/evalReviewApi';
import { createGenBrowserClient, createGenDevClient } from '../components/evalReview/genLibraryApi';
import { HOUSE_RULES } from '../eval/creative/house-rules.mjs';
import { GenLibraryStore } from '../eval/review/gen-store.mjs';
import { createGenLibraryMiddleware } from '../server/genLibraryMiddleware';
import type { GenChecksDocument, GenItem } from '../types/evalGen';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const item = (id: string, group: string, extra: Partial<GenItem> = {}): GenItem => ({ schema: 'iris.gen-item/1', id, group, kind: 'image', media: `media/${id}.png`, brief: `任务 ${group}`, source: 'mock', model: `模型-${id}`, attempt: 1, ...extra } as GenItem);
const ITEMS = [item('p1', 'poster'), item('p2', 'poster', { attempt: 2 }), item('solo', 'solo')];
const verifier = { id: 'iris-creative-probe', version: '1.0.0', hash: 'abcdef012345' };
const CHECKS: GenChecksDocument = {
  schema: 'iris.creative-checks/1', verifier, generatedAt: 't',
  items: [
    { itemId: 'p1', artifactHash: 'x', verifier, results: [
      { id: 'decodes', text: '文件能完整解码', kind: 'measured', origin: 'iris-convention', status: 'pass', measured: 'decodes', expected: 'decodes' },
      { id: 'common-aspect', text: '画幅是常见比例之一', kind: 'measured', origin: 'iris-convention', status: 'fail', measured: '1408×768 (1.833, nearest 16:9 off 3.1%)', expected: 'one of 16:9 …' },
      { id: 'lufs', text: '有声音时整体响度 -14 LUFS（±1.5）', kind: 'measured', origin: 'iris-convention', status: 'unknown', measured: null, expected: '-14 LUFS ±1.5' },
    ] },
    { itemId: 'p2', artifactHash: 'y', verifier, deliverable: false, results: [
      { id: 'decodes', text: '文件能完整解码', kind: 'measured', origin: 'iris-convention', status: 'pass', measured: 'decodes', expected: 'decodes' },
      { id: 'common-aspect', text: '画幅是常见比例之一', kind: 'measured', origin: 'iris-convention', scope: 'deliverable', status: 'n/a', measured: null, expected: '只查成片交付物', note: '中间素材（标签：asset-sheet）' },
    ] },
  ],
};

function picked(withChecks: boolean): File[] {
  const file = (path: string, body: BlobPart) => {
    const entry = new File([body], path.split('/').pop()!);
    Object.defineProperty(entry, 'webkitRelativePath', { value: `lib/${path}` });
    return entry;
  };
  return [
    file('manifest.jsonl', ITEMS.map(row => JSON.stringify(row)).join('\n')),
    ...ITEMS.map(row => file(row.media, new Uint8Array(PNG))),
    ...(withChecks ? [file('creative-checks.json', JSON.stringify(CHECKS))] : []),
  ];
}

describe('生成 · 检查清单（脚本测量）', () => {
  beforeEach(() => localStorage.clear());

  it('shows each measured check with its status and the measured value inline; the queue flags failing items', async () => {
    const genClient = createGenBrowserClient(file => `blob:test/${file.name}`);
    await genClient.importFiles!(picked(true));
    render(<EvalReviewWorkbench initialClient={createBrowserClient()} initialGenClient={genClient} initialView="gen" />);
    await screen.findByTestId('evr-gen-queue');
    expect(screen.getAllByTestId('evr-gen-check-tag')).toHaveLength(1);
    expect(screen.getByTestId('evr-gen-check-tag')).toHaveTextContent('1 项检查没过');
    fireEvent.click(screen.getAllByTestId('evr-gen-item')[0]);
    const block = await screen.findByTestId('evr-gen-checks');
    expect(block).toHaveTextContent('检查 · 脚本测量 1 / 3 通过');
    const rows = within(block).getAllByTestId('evr-gen-check');
    expect(rows.map(row => row.getAttribute('data-status'))).toEqual(['pass', 'fail', 'unknown']);
    expect(rows[1]).toHaveTextContent('实测 1408×768 (1.833, nearest 16:9 off 3.1%)，要求 one of 16:9 …');
    expect(rows[0]).not.toHaveTextContent('要求');
    expect(rows[2]).toHaveTextContent('实测 —');
    expect(block).toHaveTextContent('iris-creative-probe 1.0.0');
    expect(document.body.textContent).not.toMatch(/评分|打分|总分|\/ ?5 分/);
  });

  it('不适用 rows (a convention on an intermediate) count neither as pass nor fail and do not flag the item', async () => {
    const genClient = createGenBrowserClient(file => `blob:test/${file.name}`);
    await genClient.importFiles!(picked(true));
    render(<EvalReviewWorkbench initialClient={createBrowserClient()} initialGenClient={genClient} initialView="gen" />);
    await screen.findByTestId('evr-gen-queue');
    expect(screen.getAllByTestId('evr-gen-check-tag')).toHaveLength(1);
    fireEvent.click(screen.getAllByTestId('evr-gen-item')[1]);
    const block = await screen.findByTestId('evr-gen-checks');
    expect(block).toHaveTextContent('检查 · 脚本测量 1 / 1 通过 · 1 项不适用');
    const rows = within(block).getAllByTestId('evr-gen-check');
    expect(rows.map(row => row.getAttribute('data-status'))).toEqual(['pass', 'n/a']);
    expect(rows[1]).toHaveTextContent('不适用：画幅是常见比例之一');
    expect(rows[1]).toHaveTextContent('不适用：中间素材（标签：asset-sheet），只查成片交付物');
    expect(rows[1]).not.toHaveTextContent('实测');
    expect(rows[1]).not.toHaveTextContent('不通过');
  });

  it('without creative-checks.json there is no checklist and no flag (nothing invented)', async () => {
    const genClient = createGenBrowserClient(file => `blob:test/${file.name}`);
    await genClient.importFiles!(picked(false));
    render(<EvalReviewWorkbench initialClient={createBrowserClient()} initialGenClient={genClient} initialView="gen" />);
    await screen.findByTestId('evr-gen-queue');
    expect(screen.queryByTestId('evr-gen-check-tag')).toBeNull();
    fireEvent.click(screen.getAllByTestId('evr-gen-item')[0]);
    await screen.findByTestId('evr-gen-review');
    expect(screen.queryByTestId('evr-gen-checks')).toBeNull();
  });
});

describe('生成 · 两两比较：中立 / 按 Iris 风格，理由标口味 / 手艺', () => {
  beforeEach(() => localStorage.clear());

  it('the mode switch shows the house rules only in 按 Iris 风格; each mode keeps its own choice; the reason tag is saved', async () => {
    const genClient = createGenBrowserClient(file => `blob:test/${file.name}`);
    await genClient.importFiles!(picked(false));
    render(<EvalReviewWorkbench initialClient={createBrowserClient()} initialGenClient={genClient} initialView="gen" />);
    await screen.findByTestId('evr-gen-queue');
    fireEvent.change(screen.getByTestId('evr-gen-mode'), { target: { value: 'ab' } });
    await screen.findByTestId('evr-gen-ab');
    expect(screen.getByTestId('evr-ab-mode-tag')).toHaveTextContent('中立');
    expect(screen.queryByTestId('evr-ab-house-rules')).toBeNull();
    // a tag needs a reason first
    expect(screen.getByTestId('evr-ab-tag-craft')).toBeDisabled();
    fireEvent.keyDown(window, { key: 'a' });
    fireEvent.change(screen.getByTestId('evr-ab-reason'), { target: { value: '开头一秒是黑的' } });
    fireEvent.click(screen.getByTestId('evr-ab-tag-craft'));
    expect(screen.getByTestId('evr-ab-tag-craft')).toHaveAttribute('aria-pressed', 'true');
    await act(async () => { fireEvent.click(screen.getByText('保存')); });
    await waitFor(() => expect(screen.getByTestId('evr-ab-count')).toHaveTextContent('中立 · 已比较 1 / 1 对'));

    fireEvent.change(screen.getByTestId('evr-ab-mode'), { target: { value: 'house' } });
    const rules = await screen.findByTestId('evr-ab-house-rules');
    expect(within(rules).getAllByRole('listitem')).toHaveLength(HOUSE_RULES.length);
    expect(rules).toHaveTextContent('用户给的品牌和参考优先');
    expect(screen.getByTestId('evr-ab-count')).toHaveTextContent('按 Iris 风格 · 已比较 0 / 1 对');
    expect(screen.getByTestId('evr-ab-tag-craft')).toHaveAttribute('aria-pressed', 'false');
    fireEvent.keyDown(window, { key: 'b' });
    fireEvent.change(screen.getByTestId('evr-ab-reason'), { target: { value: '更喜欢暖色' } });
    fireEvent.click(screen.getByTestId('evr-ab-tag-taste'));
    await act(async () => { fireEvent.click(screen.getByText('保存')); });
    await waitFor(() => expect(screen.getByTestId('evr-ab-count')).toHaveTextContent('按 Iris 风格 · 已比较 1 / 1 对'));

    const saved = await genClient.listComparisons!();
    expect(saved).toHaveLength(2);
    expect(saved.find(row => row.mode === 'neutral')).toMatchObject({ reason: '开头一秒是黑的', reasonTag: 'craft' });
    expect(saved.find(row => row.mode === 'house')).toMatchObject({ reason: '更喜欢暖色', reasonTag: 'taste' });
    expect(document.body.textContent).not.toMatch(/评分|打分|总分/);
  });
});

describe('dev API · checks', () => {
  let server: Server;
  let base = '';
  let dir = '';
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'iris-checks-'));
    mkdirSync(join(dir, 'media'), { recursive: true });
    writeFileSync(join(dir, 'manifest.jsonl'), ITEMS.map(row => JSON.stringify(row)).join('\n'));
    for (const row of ITEMS) writeFileSync(join(dir, row.media), PNG);
    const store = new GenLibraryStore({ dir });
    const middleware = createGenLibraryMiddleware(() => store as never, dir);
    server = createServer((req, res) => middleware(req as never, res, () => { res.statusCode = 404; res.end('next'); }));
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });
  afterAll(async () => {
    await new Promise(done => server.close(done));
    rmSync(dir, { recursive: true, force: true });
  });

  it('serves creative-checks.json when the probe has run, null before, and a broken file as null', async () => {
    const client = createGenDevClient((input, init) => fetch(`${base}${String(input)}`, init));
    expect(await client.listChecks!()).toBeNull();
    writeFileSync(join(dir, 'creative-checks.json'), JSON.stringify(CHECKS));
    expect((await client.listChecks!())?.items[0].itemId).toBe('p1');
    writeFileSync(join(dir, 'creative-checks.json'), '{ nope');
    expect(await client.listChecks!()).toBeNull();
  });
});
