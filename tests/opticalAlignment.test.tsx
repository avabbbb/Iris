// Guard: 连接, 设置 and 评测工作台 are aligned on what the eye sees (ink edges), not on boxes (2026-12-18 user: "要做成视觉对齐的，
// 而不是代码对齐"). The pixel numbers were measured from screenshots (scripts outside the repo); this keeps the rules that
// produced them from drifting back.
import { fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConnectionRow } from '../components/agent/ConnectionRow';
import { ChannelList } from '../components/settings/ChannelList';
import type { UserApiKey } from '../types';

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

describe('optical alignment · 设置 (same ConnectionRow, 2026-12-19)', () => {
  const conn = () => css('styles/connections.css');
  it('the dialog shares the Connections text edge: well 4 + row 14 + dot 8 + gap 12 = 38', () => {
    expect(conn()).toMatch(/\.settings-dialog \{ --conn-edge: 38px; \}/);
  });
  it('section titles, details, notes and empty-state lines sit on the row text edge, not on the well edge', () => {
    for (const sel of ['.settings-dialog .settings-group__head', '.settings-dialog .settings-group > .settings-group__note', '.settings-dialog .settings-stack > .settings-group__note', '.settings-dialog .settings-group > .settings-group__title']) {
      expect(conn(), sel).toMatch(new RegExp(`${sel.replace(/[.>]/g, m => `\\${m}`)}[,\\s][^{]*\\{ padding-left: var\\(--conn-edge\\); \\}`));
    }
    expect(conn()).toMatch(/\.settings-dialog \.settings-api-section__header > \.settings-group__title \{ padding-left: calc\(var\(--conn-edge\) - var\(--craft-s-1\)\); \}/);
    expect(conn()).toMatch(/\.settings-dialog \.conn-status-line \{ padding-left: calc\(var\(--conn-edge\) - var\(--craft-s-1\)\); \}/);
  });
  it('frame axis: the first tab label hangs on the dialog title / well edge (its indicator follows the text)', () => {
    expect(conn()).toMatch(/\.settings-dialog \.settings-dialog__tabs \[role='tab'\]:first-child \{ padding-left: 0; \}/);
    expect(conn()).toMatch(/\[role='tab'\]:first-child > \.settings-dialog__tab-indicator \{ left: 0; \}/);
  });
  it('one trailing column: labelled actions end on col 3, col 4 is a 32px slot, a switch ends on that slot', () => {
    expect(conn()).toMatch(/\.settings-dialog \.conn-row__main \{ grid-template-columns: 8px minmax\(0, 1fr\) auto 32px; \}/);
    expect(conn()).toMatch(/\.settings-dialog \.conn-row__main > \.conn-switch \{ grid-column: 3 \/ 5; justify-self: end; \}/);
  });
  it('the dot sits on the first text line however tall the text is (wrapping state, state-only row)', () => {
    expect(conn()).toMatch(/\.settings-dialog \.conn-row__main \{ align-content: center; \}/);
    expect(conn()).toMatch(/\.settings-dialog \.conn-row__main > \.conn-row__text \{ align-self: start; \}/);
    expect(conn()).toMatch(/\.settings-dialog \.conn-row__main > \.conn-row__dot \{ align-self: start; margin-top: 5px; \}/);
    // a fixed shift would only be right for a two-line text block; Settings must not use one
    expect(conn()).not.toMatch(/\.settings-dialog[^{]*\.conn-row__dot \{[^}]*translateY/);
  });
  it('the Connections rules stay as they were', () => {
    expect(conn()).toMatch(/\.conn-page \.conn-row__dot \{ transform: translateY\(-9px\); \}/);
    expect(conn()).toMatch(/\.conn-page \.conn-row__main \{ grid-template-columns: 8px minmax\(0, 1fr\) auto 32px; \}/);
  });
  it('AI service rows render action then chevron in the row grid, so both trailing columns are filled', () => {
    const key = { id: 'k1', provider: 'openai_compatible', capabilities: ['text'], key: 'x', name: 'Relay', status: 'ok', isDefault: true } as UserApiKey;
    render(<div className="settings-dialog"><ChannelList userApiKeys={[key]} editingKeyId={null} providerLabel={item => item.name || ''} onEdit={() => {}} onDelete={() => {}} onSetDefault={() => {}} t={k => (k === 'settingsExtra.api.edit' ? '编辑' : k)} /></div>);
    const main = document.querySelector('.conn-row__main')!;
    const kids = [...main.children].map(el => el.className);
    expect(kids[0]).toBe('conn-row__dot');
    expect(kids[1]).toBe('conn-row__text');
    expect(kids[2]).toBe('conn-row__action');
    expect(kids[3]).toBe('conn-row__more');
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
  it('生成 queue: rows keep the dot as the first column and bullet of the title line; media and side column share the trace grid edges', () => {
    expect(evr()).toMatch(/\.evr-item--gen \{ grid-template-columns: 8px 48px minmax\(0, 1fr\) auto auto; \}/);
    expect(evr()).toMatch(/\.evr-item__dot \{ transform: translateY\(-9px\); \}/);
    expect(evr()).toMatch(/\.evr-gen__grid \{[^}]*grid-template-columns: minmax\(0, 1fr\) minmax\(260px, 320px\)[^}]*gap: var\(--craft-s-4\)/);
    expect(evr()).toMatch(/\.evr-gen-stage__media \{[^}]*object-fit: contain/);
  });
  it('生成 checks: the status dot is the bullet of the first text line (line 18, dot 8 → 5 down); the house rules have no disclosure triangle, so their text starts on the facts axis', () => {
    expect(evr()).toMatch(/\.evr-gen__check \{[^}]*grid-template-columns: 8px minmax\(0, 1fr\)[^}]*align-items: start/);
    expect(evr()).toMatch(/\.evr-gen__check-dot \{[^}]*height: 8px;[^}]*margin-top: 5px/);
    expect(evr()).toMatch(/\.evr-gen__check-text \{[^}]*line-height: 18px/);
    expect(evr()).toMatch(/\.evr-ab__rules summary \{[^}]*list-style: none/);
    expect(evr()).toMatch(/\.evr-ab__rules summary::-webkit-details-marker \{ display: none; \}/);
  });
  it('tables put their first and last columns on the panel text edges', () => {
    expect(evr()).toMatch(/\.evr-table tr > :first-child \{ padding-left: 0; \}/);
    expect(evr()).toMatch(/\.evr-table tr > :last-child \{ padding-right: 0; \}/);
  });
});
