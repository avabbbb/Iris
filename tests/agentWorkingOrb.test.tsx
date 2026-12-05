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
    // 2026-12-05：脸是照用户 logo 重画的矢量奶蛙（NaiwaFace），thinking = 托腮表情。
    const face = container.querySelector('.naiwa-face');
    expect(face).not.toBeNull();
    expect(face?.getAttribute('aria-hidden')).toBe('true');
    expect(face?.getAttribute('data-expression')).toBe('thinking');
    expect(container.querySelector('.naiwa-face__hand')).not.toBeNull();
  });

  it('every instance renders its own face', () => {
    const { container } = render(<><AgentOrbIcon state="working" /><AgentOrbIcon state="working" /></>);
    expect(container.querySelectorAll('.naiwa-face[data-expression="working"]').length).toBe(2);
  });

  it('stays hidden from screen readers at the 20px inline size unless labelled', () => {
    const { container, rerender } = render(<AgentOrbIcon state="searching" />);
    const icon = container.querySelector('.agent-orb') as HTMLElement;
    expect(icon.dataset.state).toBe('searching');
    expect(icon.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelector('.naiwa-face')?.getAttribute('width')).toBe('20');
    rerender(<AgentOrbIcon state="working" label="运行中" />);
    expect(screen.getByRole('img', { name: '运行中' })).toBeTruthy();
  });
});
