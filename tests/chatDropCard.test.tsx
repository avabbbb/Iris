// 守卫（chat2 step 4，2026-12-01）：把图片 / 视频拖到整段对话（不只是输入框）上，出现立体拖放卡（文件夹插画 + 描边高光）；
// 松手走现有附件入口（视频 → 本轮附件，图片 → 画布节点并引用）；不是媒体的拖拽不出卡；减弱动效时静止；只用 token。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { IrisAgentPanel } from '../components/agent/IrisAgentPanel';
import { createWorkflowProject } from '../components/workflow/store';
import { getManagedAgentConnection } from '../services/managedAgentConnection';

vi.mock('../services/managedAgentConnection', () => ({ getManagedAgentConnection: vi.fn() }));
const insertLocalImagesIntoProject = vi.hoisted(() => vi.fn());
vi.mock('../components/workflow/WorkflowWorkspace', () => ({ insertLocalImagesIntoProject }));

const css = readFileSync(resolve(__dirname, '../styles/chatComposerPlus.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
const fileItem = (type: string) => ({ kind: 'file', type });

describe('drop card over the chat', () => {
  beforeEach(() => {
    vi.mocked(getManagedAgentConnection).mockResolvedValue({ state: 'ready', url: '', token: 't', managed: true });
    vi.stubGlobal('fetch', vi.fn(async () => json({ sessionId: 's', projectId: 'project-drop', running: false, messages: [] })));
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() }));
  });
  afterEach(() => vi.unstubAllGlobals());

  const renderPanel = async () => {
    render(<IrisAgentPanel project={{ ...createWorkflowProject('拖放项目'), id: 'project-drop' }} onActivityChange={vi.fn()} onOpenSettings={vi.fn()} />);
    await screen.findByTestId('agent-composer');
    return document.querySelector('.workflow-agent__body') as HTMLElement;
  };

  it('dragging media over the message area shows the dimensional drop card; leaving hides it', async () => {
    const body = await renderPanel();
    const messages = body.querySelector('.agent-conversation__messages') as HTMLElement;
    fireEvent.dragEnter(messages, { dataTransfer: { items: [fileItem('video/mp4'), fileItem('image/png')], files: [] } });
    const card = await screen.findByTestId('agent-drop-card');
    expect(card.querySelector('svg.agent-drop-card__folder')).not.toBeNull();
    expect(card).toHaveTextContent('松手加入 2 个文件');
    expect(body).toHaveAttribute('data-drop-active');
    fireEvent.dragLeave(messages, { dataTransfer: { items: [fileItem('video/mp4')], files: [] } });
    expect(screen.queryByTestId('agent-drop-card')).toBeNull();
  });

  it('non-media drags (text, skills) do not show the card', async () => {
    const body = await renderPanel();
    fireEvent.dragEnter(body, { dataTransfer: { items: [{ kind: 'string', type: 'text/plain' }], files: [] } });
    expect(screen.queryByTestId('agent-drop-card')).toBeNull();
  });

  it('dropping on the message area uses the existing ingest: a video becomes an attachment', async () => {
    const body = await renderPanel();
    const messages = body.querySelector('.agent-conversation__messages') as HTMLElement;
    fireEvent.dragEnter(messages, { dataTransfer: { items: [fileItem('video/mp4')], files: [] } });
    fireEvent.drop(messages, { dataTransfer: { items: [], files: [new File(['abc'], 'clip.mp4', { type: 'video/mp4' })] } });
    expect(await screen.findByLabelText('移除附件 clip.mp4')).toBeInTheDocument();
    expect(screen.queryByTestId('agent-drop-card')).toBeNull();
  });

  it('a dropped image goes to the canvas and is referenced (same path as the composer)', async () => {
    insertLocalImagesIntoProject.mockResolvedValueOnce({ ok: true, nodes: [{ id: 'n-drop', title: '图片 1' }] });
    const body = await renderPanel();
    const file = new File(['abc'], 'ref.png', { type: 'image/png' });
    fireEvent.drop(body, { dataTransfer: { items: [], files: [file] } });
    await waitFor(() => expect(insertLocalImagesIntoProject).toHaveBeenCalledWith('project-drop', [file]));
    expect(await screen.findByLabelText('已引用内容')).toHaveTextContent('图片 1');
  });

  it('edge highlight + folder use tokens only, static under reduced motion', () => {
    expect(css).toMatch(/\.agent-drop-card \{[^}]*inset 0 0 0 1\.5px color-mix\(in srgb, var\(--isl-mint\)/);
    expect(css).toMatch(/\.agent-drop-card \{[^}]*border-radius: var\(--isl-r-lg\)/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[^@]*\.agent-drop-card,\s*\.agent-drop-card__sheet\.is-a \{ animation: none; \}/);
    expect(css).not.toMatch(/999px|border-radius: \d+px|#[0-9a-f]{3,8}\b|rgba?\(/i);
  });
});
