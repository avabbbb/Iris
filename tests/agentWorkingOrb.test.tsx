import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AgentOrbIcon, AgentWorkingOrb } from '../components/agent/AgentWorkingOrb';

describe('AgentWorkingOrb (奶蛙思考)', () => {
  it('renders the Naiwa thinking animation with the phase label, state and meta', () => {
    const { container } = render(<AgentWorkingOrb state="breathing" label="正在思考" meta="4s" />);
    const pill = screen.getByTestId('agent-working-orb');
    expect(pill.getAttribute('role')).toBe('status');
    expect(pill.dataset.state).toBe('breathing');
    expect(pill.textContent).toContain('正在思考…');
    expect(pill.textContent).toContain('4s');
    // 2026-12-03：脸是奶家人像素精灵（NaiwaPixel），32px 胶囊用 16 格完整档 × 2，thinking 是一条 12 帧的精灵条（含像素「…」）。
    const naiwa = container.querySelector('.naiq');
    expect(naiwa).not.toBeNull();
    expect(naiwa?.getAttribute('aria-hidden')).toBe('true');
    expect(naiwa?.getAttribute('data-lod')).toBe('full');
    expect(naiwa?.getAttribute('data-frames')).toBe('12');
    expect(container.querySelector('.naiq__strip')?.getAttribute('shape-rendering')).toBe('crispEdges');
  });

  it('gives each instance its own sprite frame ids', () => {
    const { container } = render(<><AgentOrbIcon state="working" /><AgentOrbIcon state="working" /></>);
    const ids = [...container.querySelectorAll('.naiq__strip defs > g')].map(node => node.id);
    expect(ids.length).toBeGreaterThan(1);
    expect(new Set(ids).size).toBe(ids.length);
    for (const use of container.querySelectorAll('.naiq__strip use')) expect(ids).toContain(use.getAttribute('href')?.slice(1));
  });

  it('drops the bubble at the 20px inline size and stays hidden from screen readers unless labelled', () => {
    const { container, rerender } = render(<AgentOrbIcon state="searching" />);
    const icon = container.querySelector('.agent-orb') as HTMLElement;
    expect(icon.dataset.state).toBe('searching');
    expect(icon.getAttribute('aria-hidden')).toBe('true');
    // 20px：10 格头像档，不画叠层（没有「…」）。
    expect(container.querySelector('.naiq')?.getAttribute('data-lod')).toBe('micro');
    rerender(<AgentOrbIcon state="working" label="运行中" />);
    expect(screen.getByRole('img', { name: '运行中' })).toBeTruthy();
  });
});
