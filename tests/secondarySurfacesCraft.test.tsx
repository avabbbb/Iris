// Guard: the secondary surfaces (Connections, Agent Assets, Skill Hub, Settings / Model Mapping) follow the
// Hark-quiet standard (DESIGN §17.11): one well per group, quiet rows (status dot · name · one-line state · a single
// action), details disclosed in place; rounded rectangles, no dashed borders, concentric radii, scoped styles.
import { fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConnectionRow } from '../components/agent/ConnectionRow';
import { AgentConnectionsPage } from '../components/agent/AgentWorkspace';
import { LiveCreativeHostsPanel } from '../components/agent/LiveCreativeHostsPanel';

const root = resolve(__dirname, '..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');
const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');

describe('secondary surfaces · connection rows', () => {
  it('a row is dot + name + one-line state + one action, and details stay hidden until asked for', () => {
    render(
      <div className="conn-well">
        <ConnectionRow
          status="on"
          name="Iris Bridge"
          state="已连接"
          action={<button type="button" className="conn-row__action">重新检测</button>}
          details={<p>说明文字</p>}
        />
      </div>,
    );
    const row = document.querySelector('.conn-row')!;
    expect(row).toHaveAttribute('data-status', 'on');
    expect(row.querySelector('.conn-row__dot')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByRole('heading', { name: 'Iris Bridge' })).toBeInTheDocument();
    expect(row.querySelectorAll('.conn-row__main > .conn-row__action')).toHaveLength(1);
    const more = screen.getByRole('button', { name: '详情' });
    const details = document.getElementById(more.getAttribute('aria-controls')!)!;
    expect(details).toHaveAttribute('hidden');
    fireEvent.click(more);
    expect(more).toHaveAttribute('aria-expanded', 'true');
    expect(details).not.toHaveAttribute('hidden');
  });

  it('Connections page: rows replace the old stacked cards; no inline borders or backgrounds are left behind', () => {
    render(<AgentConnectionsPage project={null} />);
    expect(screen.getByRole('heading', { level: 1, name: '连接' })).toBeInTheDocument();
    expect(document.querySelectorAll('.conn-well').length).toBe(4);
    expect(document.querySelectorAll('.conn-row').length).toBeGreaterThanOrEqual(5);
    for (const src of ['components/agent/AgentWorkspace.tsx', 'components/agent/LiveCreativeHostsPanel.tsx']) {
      const page = read(src).split('export function AgentDrawerEmptyState')[0];
      expect(page, src).not.toMatch(/borderColor:|background: 'var\(--isl-surface/);
      expect(page, src).not.toMatch(/rounded-full|rounded-xl border/);
    }
  });

  it('bridge state is text, not only a colour; the copy test strings survive', () => {
    render(<LiveCreativeHostsPanel />);
    expect(screen.getByTestId('live-bridge-badge')).toHaveAttribute('data-online', 'false');
    expect(screen.getByTestId('live-bridge-badge')).toHaveTextContent('未连接');
    expect(screen.getByTestId('live-hosts-refresh-btn')).toHaveClass('conn-row__action');
  });
});

describe('secondary surfaces · styles', () => {
  const css = () => strip(read('styles/connections.css'));
  it('concentric radii: well 20 → row 20 − 4 → action row − 8; rounded rectangles only', () => {
    expect(css()).toMatch(/--conn-well-r: var\(--craft-r-lg\)/);
    expect(css()).toMatch(/--conn-row-r: calc\(var\(--conn-well-r\) - var\(--craft-s-1\)\)/);
    expect(css()).toMatch(/\.conn-row__more \{[^}]*border-radius: calc\(var\(--conn-row-r, 16px\) - var\(--craft-s-2\)\)/);
    expect(css()).not.toMatch(/999px|--isl-r-pill|--isl-r-round/);
  });
  it('quiet: no dashed borders, no per-row borders, states are fills; focus ring and reduced motion exist', () => {
    expect(css()).not.toMatch(/dashed/);
    expect(css()).not.toMatch(/\.conn-row \{[^}]*border:/);
    expect(css()).toMatch(/\.conn-row:hover[^{]*\{[^}]*background: var\(--craft-hover\)/);
    expect(css()).toMatch(/:focus-visible[^{]*\{[^}]*var\(--craft-focus\)/);
    expect(css()).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    expect(css()).toMatch(/@container connwell \(max-width: 440px\)/);
  });
});

describe('secondary surfaces · Settings, Skill Hub, Agent assets', () => {
  it('Settings: AI services are well rows with one action; model mapping rows are whole-line disclosures; no dashed boxes', () => {
    const list = read('components/settings/ChannelList.tsx');
    expect(list).toMatch(/className="conn-well" data-testid="settings-channel-list"/);
    expect(list).toMatch(/<ConnectionRow/);
    expect(list).not.toMatch(/COLUMNS|border-t border/);
    const panel = read('components/SettingsPanel.tsx').split('API Key 添加/编辑弹窗')[0];
    expect(panel).not.toMatch(/border-dashed/);
    expect(panel).toMatch(/className="conn-row__main conn-row__toggle"/);
    expect(panel).not.toMatch(/#2A3140|#E4E7EC|#161A22/);
    expect(read('components/settings/ExtensionPairingSection.tsx')).not.toMatch(/#[0-9A-Fa-f]{6}/);
  });

  it('Skill Hub: skills are clean 4:3 cover tiles in the original pane (no frame, no lift, no shadow); the title / credit pill and actions wait for hover or focus', () => {
    const hub = strip(read('styles/studioHub.css'));
    const rule = (sel: string) => hub.match(new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' \\{([^}]*)\\}'))?.[1] ?? '';
    expect(rule('.studio-hub__grid')).toMatch(/grid-template-columns: repeat\(auto-fill, minmax\(224px, 1fr\)\)/);
    expect(rule('.studio-hub__grid')).toMatch(/--card-r: var\(--craft-r-md, 14px\)/);
    expect(rule('.studio-hub__card')).toMatch(/aspect-ratio: 4 \/ 3/);
    expect(rule('.studio-hub__card')).toMatch(/border-radius: var\(--card-r, 14px\)/);
    expect(rule('.studio-hub__card')).not.toMatch(/box-shadow|border:/);
    expect(hub).not.toMatch(/\.studio-hub__card:hover[^{]*\{[^}]*(translateY\(-|box-shadow)/);
    expect(rule('.studio-hub__card-cover img')).toMatch(/object-position: center top/);
    expect(rule('.studio-hub__card-credit')).toMatch(/flex: none/);
    expect(hub).toMatch(/\.studio-hub__card-label,\s*\.studio-hub__card-foot > \* \{ opacity: 0;/);
    expect(hub).toMatch(/\.studio-hub__card-open:focus-visible::after \{ box-shadow: inset 0 0 0 2px var\(--isl-mint\)/);
    expect(hub).toMatch(/@media \(hover: none\)/);
    expect(hub).toMatch(/\.studio-hub__library \.local-folder-hint \{[^}]*font-size: var\(--craft-t-small\)/);
  });

  it('Agent assets dock: grouped by spacing (no divider lines), quiet op buttons and asset rows without borders', () => {
    const chat = strip(read('styles/agentChatPage.css'));
    const rule = (sel: string) => chat.match(new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' \\{([^}]*)\\}'))?.[1] ?? '';
    expect(rule('.chat-side__op-btn')).toMatch(/border: 0/);
    expect(rule('.chat-side__asset-row')).not.toMatch(/border: 1px/);
    expect(chat).not.toMatch(/\.chat-side__ops-wrap,[\s\S]*?\{[^}]*border-top/);
    expect(rule('.chat-side__connector-thumb')).not.toMatch(/border: 1px/);
  });

  it('Settings at 375px: header wraps instead of crushing the title, mobile master list is one well of quiet rows, key dialog uses tokens', () => {
    const conn = strip(read('styles/connections.css'));
    expect(conn).toMatch(/\.settings-dialog \.settings-dialog__header \{[^}]*flex-wrap: wrap/);
    expect(conn).toMatch(/\.settings-dialog \.settings-dialog__header > div:first-child \{[^}]*flex: 1 1 240px/);
    const adaptive = strip(read('styles/adaptive.css'));
    const navRule = adaptive.match(/\.settings-dialog__mobile-nav \{([^}]*)\}/)?.[1] ?? '';
    expect(navRule).toMatch(/background: var\(--craft-content-raised\)/);
    const rowRule = adaptive.match(/\.settings-dialog__mobile-nav button \{([^}]*)\}/)?.[1] ?? '';
    expect(rowRule).toMatch(/border: 0/);
    expect(rowRule).not.toMatch(/border: 1px/);
    expect(adaptive).toMatch(/\.settings-dialog__tabs\.is-detail ~ \.settings-dialog__mobile-nav \{ display: none; \}/);
    const panel = read('components/SettingsPanel.tsx');
    const start = panel.indexOf('className="isl-shell settings-key-dialog ');
    const dialog = panel.slice(start, panel.indexOf('</motion.div>', panel.indexOf('settings-key-dialog__footer-actions', start)));
    expect(start).toBeGreaterThan(0);
    expect(dialog).not.toMatch(/#[0-9A-Fa-f]{6}\b/);
    expect(dialog).not.toMatch(/\b(?:bg|text|border|ring)-(?:blue|red|amber|emerald|green)-\d/);
    expect(read('components/settings/DeepSeekExtensionsSection.tsx')).not.toMatch(/#[0-9A-Fa-f]{6}\b/);
  });
});

// 2026-12-18 user (连接 → 评测工作台 → 轨迹): the one-colour-per-role left stripes on message blocks, suggested notes and the
// 示例数据 banner read as "AI-looking". Roles are muted labels and Iris-chat shapes now; a side stripe must not come back,
// whether written as a border or as an inset box-shadow.
describe('secondary surfaces · no coloured side stripes (eval workbench, Connections)', () => {
  const stripe = /border-(?:left|right|inline-start|inline-end)(?:-color|-width)?\s*:(?!\s*(?:0|none)\b)|inset\s+-?(?:[1-9]\d*|0?\.\d*[1-9])(?:\.\d+)?px\s+0(?:px)?\s+0(?:px)?\s+(?!0)/;
  it.each(['styles/evalReview.css', 'styles/connections.css'])('%s has no left / right accent stripe', path => {
    expect(strip(read(path))).not.toMatch(stripe);
  });
  it('eval workbench and connection components set no inline side borders', () => {
    for (const path of ['components/evalReview/EvalReviewWorkbench.tsx', 'components/evalReview/GenLibraryView.tsx', 'components/evalReview/VerdictBar.tsx', 'components/agent/ConnectionRow.tsx', 'components/agent/LiveCreativeHostsPanel.tsx']) {
      expect(read(path)).not.toMatch(/border(?:Left|Right|InlineStart|InlineEnd)\b/);
    }
  });
  it('the guard itself catches both spellings of a stripe', () => {
    expect('.a { box-shadow: inset 3px 0 0 var(--isl-sun); }').toMatch(stripe);
    expect('.a { border-left: 2px solid var(--isl-mint); }').toMatch(stripe);
    expect('.a { box-shadow: inset 0 1px 0 var(--x), inset 0 0 0 1px var(--y); }').not.toMatch(stripe);
  });
});
