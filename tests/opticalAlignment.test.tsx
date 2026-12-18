// Guard: 连接 and 评测工作台 are aligned on what the eye sees (ink edges), not on boxes (2026-12-18 user: "要做成视觉对齐的，
// 而不是代码对齐"). The pixel numbers were measured from screenshots (scripts outside the repo); this keeps the rules that
// produced them from drifting back.
import { fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConnectionRow } from '../components/agent/ConnectionRow';

const root = resolve(__dirname, '..');
const css = (path: string) => readFileSync(resolve(root, path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('optical alignment · 连接', () => {
  const conn = () => css('styles/connections.css');
  it('title, subtitle, group labels and footnote sit on the row TEXT edge (well 4 + row 14 + dot 8 + gap 12)', () => {
    expect(conn()).toMatch(/\.conn-page \{[^}]*--conn-edge: 38px/);
    for (const sel of ['.conn-page__head', '.conn-page__label', '.conn-page__foot']) {
      expect(conn()).toMatch(new RegExp(`${sel.replace(/[.]/g, '\\.')} \\{[^}]*var\\(--conn-edge\\)`));
    }
  });
  it('one trailing column: labelled actions end on col 3, col 4 is always a 32px chevron slot', () => {
    expect(conn()).toMatch(/\.conn-page \.conn-row__main \{ grid-template-columns: 8px minmax\(0, 1fr\) auto 32px; \}/);
    expect(conn()).toMatch(/\.conn-page \.conn-row__main > \.conn-row__action--toggle \{ grid-column: 3; \}/);
  });
  it('the status dot is a bullet for the name line, not centred between name and state', () => {
    expect(conn()).toMatch(/\.conn-page \.conn-row__dot \{ transform: translateY\(-9px\); \}/);
  });
  it('a labelled disclosure keeps its chevron in the chevron column, as a pointer-only twin of the button', () => {
    render(<div className="conn-well"><ConnectionRow status="idle" name="Langfuse" state="未配置" detailsLabel="配置" details={<p>说明</p>} /></div>);
    const button = screen.getByRole('button', { name: '配置' });
    const twin = document.querySelector('.conn-row__main > .conn-row__more')!;
    expect(twin).toHaveAttribute('aria-hidden', 'true');
    expect(twin).toHaveAttribute('tabindex', '-1');
    expect(button.querySelector('.conn-row__chev')).toBeNull();
    fireEvent.click(twin);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(document.querySelectorAll('.conn-row__main .conn-row__action')).toHaveLength(1);
  });
});

describe('optical alignment · 评测工作台', () => {
  const evr = () => css('styles/evalReview.css');
  it('outer axis: the back arrow hangs so its ink starts on the cards\' edge; Iris replies have no extra inset', () => {
    expect(evr()).toMatch(/\.evr__back \{ margin-left: -11px; \}/);
    expect(evr()).not.toMatch(/\.evr-step\[data-role='iris'\] \{ padding/);
    expect(evr()).not.toMatch(/\.evr-queue__note \{ padding-left/);
  });
  it('facts: one grid, values top-aligned across columns, unmet-requirement lines on the card text edge', () => {
    expect(evr()).toMatch(/\.evr-facts__grid \{[^}]*grid-template-columns: repeat\(4, minmax\(0, 1fr\)\)/);
    expect(evr()).toMatch(/\.evr-facts__grid div \{[^}]*align-content: start/);
    expect(evr()).toMatch(/\.evr-facts__broken \{[^}]*padding: 0;[^}]*list-style: none/);
  });
  it('timeline and notes start on one line; the stuck verdict bar never shows the timeline under it', () => {
    expect(evr()).toMatch(/\.evr-trace__body > \.evr-sep:first-child \{ margin-top: 0; \}/);
    expect(evr()).toMatch(/\.evr-verdict::after \{[^}]*background: var\(--app-bg\)/);
  });
  it('tables put their first and last columns on the panel text edges', () => {
    expect(evr()).toMatch(/\.evr-table tr > :first-child \{ padding-left: 0; \}/);
    expect(evr()).toMatch(/\.evr-table tr > :last-child \{ padding-right: 0; \}/);
  });
});
