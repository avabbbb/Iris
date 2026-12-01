// 守卫（chat2 step 1，2026-12-01）：输入框麦克风录音时，顶部出现薄荷丝带波形 + 实时转写行；
// 浏览器没有 Web Speech API 时麦克风不显示；减弱动效时波形静止；样式只用 token、不用胶囊圆角。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AgentVoiceRibbon, ribbonPath } from '../components/agent/AgentVoiceRibbon';
import { IrisAgentPanel } from '../components/agent/IrisAgentPanel';
import { createWorkflowProject } from '../components/workflow/store';
import { getManagedAgentConnection } from '../services/managedAgentConnection';

vi.mock('../services/managedAgentConnection', () => ({ getManagedAgentConnection: vi.fn() }));

const root = resolve(__dirname, '..');
const css = readFileSync(resolve(root, 'styles/chatComposerPlus.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

class FakeRecognition {
  static last: FakeRecognition | null = null;
  lang = ''; continuous = false; interimResults = false;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((event: { error?: string }) => void) | null = null;
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0?: { transcript: string } }> }) => void) | null = null;
  constructor() { FakeRecognition.last = this; }
  start() { this.onstart?.(); }
  stop() { this.onend?.(); }
  abort() { /* noop */ }
}

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
const renderPanel = () => render(<IrisAgentPanel project={{ ...createWorkflowProject('语音项目'), id: 'project-voice' }} onActivityChange={vi.fn()} onOpenSettings={vi.fn()} />);

describe('composer voice ribbon', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
    delete (window as unknown as Record<string, unknown>).SpeechRecognition;
  });

  it('ribbon path is a seamless two-period loop (translateX(-240) lands on the same curve)', () => {
    const path = ribbonPath(6, 0);
    expect(path.startsWith('M0.0 12.00')).toBe(true);
    // 每 240 一个周期：x=240 处与 x=0 同高。
    expect(path).toMatch(/L240\.0 12\.00/);
  });

  it('renders nothing while idle, a live transcript line while listening, and a static wave under reduced motion', () => {
    const { rerender, container } = render(<AgentVoiceRibbon listening={false} transcript="" />);
    expect(container.firstChild).toBeNull();
    rerender(<AgentVoiceRibbon listening transcript="" />);
    expect(screen.getByTestId('agent-voice-transcript')).toHaveTextContent('正在聆听…');
    rerender(<AgentVoiceRibbon listening transcript="第三个镜头改成雨天" />);
    expect(screen.getByTestId('agent-voice-transcript')).toHaveTextContent('第三个镜头改成雨天');
    expect(screen.getByTestId('agent-voice-transcript')).toHaveAttribute('aria-live', 'polite');
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[^}]*\.agent-voice-ribbon__line \{ animation: none; \}/);
    expect(css).toMatch(/\.agent-voice-ribbon\[data-static\] \.agent-voice-ribbon__line \{ animation: none; \}/);
  });

  it('hides the mic when the browser has no SpeechRecognition', async () => {
    vi.mocked(getManagedAgentConnection).mockResolvedValue({ state: 'ready', url: '', token: 't', managed: true });
    vi.stubGlobal('fetch', vi.fn(async () => json({ sessionId: 's', projectId: 'project-voice', running: false, messages: [] })));
    renderPanel();
    await screen.findByTestId('agent-composer');
    expect(screen.queryByTestId('agent-composer-voice-btn')).toBeNull();
  });

  it('mic records → ribbon + interim transcript inside the composer; final text lands in the input', async () => {
    (window as unknown as Record<string, unknown>).webkitSpeechRecognition = FakeRecognition;
    vi.mocked(getManagedAgentConnection).mockResolvedValue({ state: 'ready', url: '', token: 't', managed: true });
    vi.stubGlobal('fetch', vi.fn(async () => json({ sessionId: 's', projectId: 'project-voice', running: false, messages: [] })));
    renderPanel();
    const mic = await screen.findByTestId('agent-composer-voice-btn');
    fireEvent.click(mic);
    const composer = screen.getByTestId('agent-composer');
    expect(composer.querySelector('[data-testid="agent-voice-ribbon"]')).not.toBeNull();
    expect(mic).toHaveAttribute('aria-pressed', 'true');
    act(() => FakeRecognition.last?.onresult?.({ resultIndex: 0, results: [{ isFinal: false, 0: { transcript: '雨天街景' } }] }));
    expect(screen.getByTestId('agent-voice-transcript')).toHaveTextContent('雨天街景');
    act(() => FakeRecognition.last?.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: '雨天街景' } }] }));
    expect((composer.querySelector('textarea') as HTMLTextAreaElement).value).toContain('雨天街景');
  });

  it('tokens only: rounded rectangles, no pill radius, no raw colours', () => {
    expect(css).not.toMatch(/999px|border-radius: \d+px|#[0-9a-f]{3,8}\b|rgba?\(/i);
    expect(css).toMatch(/\.agent-voice-ribbon__line \{[^}]*stroke: var\(--isl-mint\)/);
  });
});
