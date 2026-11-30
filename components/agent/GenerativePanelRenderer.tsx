import { ArrowRight, BarChart3, Cpu, Sparkles, Trash2 } from 'lucide-react';
import {
  evaluateGenerativePanel,
  type GenerativePanelSpec,
  type LivePanelContext,
} from '../../services/generativePanels';

export function GenerativePanelCard({
  spec,
  context,
  onToggleChecklistItem,
  onRunPrompt,
  onRemove,
}: {
  spec: GenerativePanelSpec;
  context: LivePanelContext;
  onToggleChecklistItem?: (panelId: string, itemId: string) => void;
  onRunPrompt?: (prompt: string) => void;
  onRemove?: (panelId: string) => void;
}) {
  const en = context.language === 'en';
  const L = (zh: string, enText: string) => (en ? enText : zh);
  const evaluated = evaluateGenerativePanel(spec, context);
  const maxBar = Math.max(1, ...evaluated.rows.map(r => Math.abs(r.value) || 0));

  return (
    <div className="hark-widget" data-testid={`hark-gpanel-${spec.id}`} data-source={spec.dataSource} data-generated-by={spec.generatedBy}>
      <div className="hark-widget__head">
        <div style={{ minWidth: 0 }}>
          <span className="hark-widget__title">
            {spec.dataSource === 'media_usage' ? <BarChart3 size={14} /> : <Sparkles size={13} />}
            <span>{spec.title}</span>
          </span>
          <div style={{ display: 'flex', gap: 5, marginTop: 3, flexWrap: 'wrap' }}>
            <span className="hark-action-card__badge" style={{ fontSize: 9.5 }}>
              {spec.generatedBy === 'llm'
                ? <><Cpu size={9} style={{ display: 'inline', marginRight: 3 }} />{L('AI 编译', 'LLM')}{spec.generatedModel ? ` · ${spec.generatedModel}` : ''}</>
                : L('本地规格', 'Local spec')}
            </span>
            <span className="hark-action-card__badge" style={{ fontSize: 9.5, opacity: 0.8 }}>
              {spec.dataSource}
            </span>
          </div>
        </div>
        {onRemove && (
          <button
            type="button"
            className="hark-circle-btn"
            style={{ width: 24, height: 24 }}
            aria-label={L('删除面板', 'Remove panel')}
            onClick={() => onRemove(spec.id)}
          >
            <Trash2 size={12} />
          </button>
        )}
      </div>

      {spec.description && (
        <p style={{ margin: 0, fontSize: 11, color: 'var(--isl-ink-soft)', lineHeight: 1.4 }}>{spec.description}</p>
      )}

      {evaluated.kpis.length > 0 && (
        <div className="hark-kpi-row" style={{ gridTemplateColumns: `repeat(${Math.min(3, evaluated.kpis.length)}, 1fr)` }}>
          {evaluated.kpis.map(kpi => (
            <div key={kpi.label} className="hark-kpi">
              <strong style={kpi.tone === 'coral' ? { color: 'var(--isl-coral-deep)' } : undefined}>{kpi.value}</strong>
              <span>{kpi.label}</span>
            </div>
          ))}
        </div>
      )}

      {/* Data Table visualization (e.g. model cost / success rate / speed / adoption) */}
      {spec.visualization === 'data_table' && evaluated.columns && evaluated.rows.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--isl-border)', textAlign: 'left', color: 'var(--isl-ink-soft)' }}>
                {evaluated.columns.map(col => (
                  <th key={col} style={{ padding: '4px 6px', fontWeight: 600, whiteSpace: 'nowrap' }}>{col}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {evaluated.rows.slice(0, 8).map(row => (
                <tr key={row.id} style={{ borderBottom: '1px solid color-mix(in srgb, var(--isl-border) 50%, transparent)' }}>
                  {evaluated.columns!.map(col => (
                    <td key={col} style={{ padding: '5px 6px', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                      {row.cells?.[col] ?? '—'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Bar Chart visualization */}
      {spec.visualization === 'bar_chart' && evaluated.rows.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {evaluated.rows.slice(0, 6).map(row => (
            <div key={row.id} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.label}</strong>
                <span style={{ fontVariantNumeric: 'tabular-nums' }}>{row.displayValue}</span>
              </div>
              <div style={{ height: 6, borderRadius: 999, background: 'var(--hark-pill-track)', overflow: 'hidden' }}>
                <div style={{
                  width: `${Math.max(4, Math.min(100, (Math.abs(row.value) / maxBar) * 100))}%`,
                  height: '100%',
                  borderRadius: 999,
                  background: row.tone === 'coral' ? 'var(--isl-coral)' : row.tone === 'amber' ? 'var(--isl-sun)' : 'var(--isl-mint)',
                }} />
              </div>
              {row.secondary && <span style={{ fontSize: 10, color: 'var(--isl-ink-soft)' }}>{row.secondary}</span>}
            </div>
          ))}
        </div>
      )}

      {/* Checklist visualization */}
      {spec.visualization === 'checklist' && spec.items && (
        <div className="hark-checklist">
          {spec.items.map(item => (
            <label key={item.id} className={`hark-checklist-item${item.done ? ' is-done' : ''}`}>
              <input
                type="checkbox"
                checked={item.done}
                onChange={() => onToggleChecklistItem?.(spec.id, item.id)}
              />
              <span>{item.text}</span>
            </label>
          ))}
        </div>
      )}

      {/* Prompt Deck visualization */}
      {spec.visualization === 'prompt_deck' && spec.items && (
        <div className="hark-checklist">
          {spec.items.map(item => (
            <button
              key={item.id}
              type="button"
              className="hark-composer-chip"
              style={{ width: '100%', justifyContent: 'space-between' }}
              onClick={() => onRunPrompt?.(item.text)}
            >
              <span>{item.text}</span>
              <ArrowRight size={11} />
            </button>
          ))}
        </div>
      )}

      {/* Status List / Default fallback */}
      {(spec.visualization === 'status_list' || (spec.visualization === 'kpi_grid' && evaluated.rows.length > 0)) && evaluated.rows.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          {evaluated.rows.slice(0, 6).map(row => (
            <div key={row.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 11.5 }}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.label}</div>
                {row.sublabel && <div style={{ fontSize: 10, color: 'var(--isl-ink-soft)' }}>{row.sublabel}</div>}
              </div>
              <span className="hark-action-card__badge" style={{ fontSize: 10 }}>{row.displayValue}</span>
            </div>
          ))}
        </div>
      )}

      {evaluated.rows.length === 0 && spec.dataSource !== 'custom_checklist' && (
        <p style={{ margin: 0, fontSize: 11, color: 'var(--isl-ink-soft)' }}>{evaluated.emptyMessage}</p>
      )}
    </div>
  );
}
