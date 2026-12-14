import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ user: null, isLoggedIn: false }) }));
vi.mock('../services/localSkillRegistry', async importOriginal => {
  const actual = await importOriginal<typeof import('../services/localSkillRegistry')>();
  return { ...actual, createLocalSkillRegistry: vi.fn(async () => null) };
});

import { ProjectHome } from '../components/home/ProjectHome';
import { StudioHub } from '../components/studio/StudioHub';
import { createWorkflowProject, useWorkflowStore } from '../components/workflow/store';
import { useStudioHubStore } from '../stores/useStudioHubStore';
import type { AssetLibrary } from '../types';

const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
// The same library the canvas Assets panel (资产 → 个人) reads: App's assetLibrary.
const library: AssetLibrary = {
  folders: [],
  items: [
    { id: 'a1', name: 'LOGO稿', folderIds: [], tags: [], dataUrl: PIXEL, mimeType: 'image/png', width: 1, height: 1, createdAt: 2 },
    { id: 'a2', name: '奶蛙照片', folderIds: [], tags: [], dataUrl: PIXEL, mimeType: 'image/png', width: 1, height: 1, createdAt: 1 },
  ],
};
const noop = () => undefined;

// B4 (release readiness): Home → 资产 opened an empty local-folder library while the canvas
// Assets panel listed the saved assets. Home 资产 must show the same saved assets.
describe('Home 资产 shows the saved assets (B4)', () => {
  beforeEach(() => {
    useWorkflowStore.setState({ projects: [{ ...createWorkflowProject('RC项目'), id: 'p1' }], activeProjectId: 'p1', hydrated: true });
    useStudioHubStore.setState({ open: false, hub: 'skills', section: null, handlers: {} });
  });
  afterEach(() => useWorkflowStore.setState({ projects: [], activeProjectId: null }));

  it('opens 我的素材 with the assets saved to 我的素材', async () => {
    render(<>
      <ProjectHome language="zho" onOpenSettings={vi.fn()} onOpenProject={vi.fn()} />
      <StudioHub
        language="zho"
        historyItems={[]}
        onRemoveHistory={noop}
        myAssets={{ library, onRenameAsset: noop, onRemoveAsset: noop, onCreateFolder: noop, onRenameFolder: noop, onRemoveFolder: noop }}
      />
    </>);
    fireEvent.click(screen.getByRole('button', { name: '资产' }));
    const pane = await screen.findByTestId('studio-hub-my-assets');
    expect(pane).toHaveTextContent('LOGO稿');
    expect(pane).toHaveTextContent('奶蛙照片');
    expect(screen.getByRole('button', { name: '我的素材 · 2' })).toBeInTheDocument();
    // Local folders are still one click away under the same 素材库 group.
    fireEvent.click(screen.getByRole('button', { name: '素材库' }));
    expect(screen.queryByTestId('studio-hub-my-assets')).toBeNull();
  });
});
