import { describe, expect, it } from 'vitest';
import { DEFAULT_WORKSPACE_LANGUAGE, detectWorkspaceLanguage, useWorkspaceStore } from '../stores/useWorkspaceStore';

describe('workspace switching', () => {
  it('starts a fresh workspace in Chinese', () => {
    expect(DEFAULT_WORKSPACE_LANGUAGE).toBe('zho');
  });

  it('follows the browser locale for a fresh workspace', () => {
    expect(detectWorkspaceLanguage('zh-CN')).toBe('zho');
    expect(detectWorkspaceLanguage('zh-TW')).toBe('zho');
    expect(detectWorkspaceLanguage('en-US')).toBe('en');
    expect(detectWorkspaceLanguage('')).toBe('zho');
  });

  it('keeps Workflow and Agent as explicit persisted views', () => {
    useWorkspaceStore.getState().setActiveView('workflow');
    expect(useWorkspaceStore.getState().activeView).toBe('workflow');

    useWorkspaceStore.getState().setActiveView('agent');
    expect(useWorkspaceStore.getState().activeView).toBe('agent');
  });

  it('switches between the chat, canvas and connections views', () => {
    for (const view of ['chat', 'connections', 'spatial'] as const) {
      useWorkspaceStore.getState().setCanvasView(view);
      expect(useWorkspaceStore.getState().canvasView).toBe(view);
    }
  });
});
