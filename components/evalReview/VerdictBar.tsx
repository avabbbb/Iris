// The verdict bar shared by the trace review and the 生成 review: 通过 / 不通过 / 无法判断 (P / F / U) + one critique
// + 保存 / 保存并下一条. Binary verdicts only: no scale, no score.
import type { EvalVerdict } from '../../types/evalTrace';

export const VERDICT_LABELS: Record<EvalVerdict, string> = { pass: '通过', fail: '不通过', unknown: '无法判断' };
const KEYS: Record<EvalVerdict, string> = { pass: 'P', fail: 'F', unknown: 'U' };

export function VerdictBar({ verdict, onVerdict, critique, onCritique, onSave, status, placeholder }: {
  verdict: EvalVerdict | null;
  onVerdict: (verdict: EvalVerdict) => void;
  critique: string;
  onCritique: (critique: string) => void;
  onSave: (andNext: boolean) => void;
  status?: string;
  placeholder: string;
}) {
  return (
    <div className="evr-verdict" data-testid="evr-verdict">
      <div className="evr-verdict__buttons" role="radiogroup" aria-label="结论">
        {(['pass', 'fail', 'unknown'] as EvalVerdict[]).map(entry => (
          <button
            key={entry}
            type="button"
            role="radio"
            aria-checked={verdict === entry}
            className="evr-verdict__btn"
            data-verdict={entry}
            data-testid={`evr-verdict-${entry}`}
            onClick={() => onVerdict(entry)}
          >
            {VERDICT_LABELS[entry]}<kbd>{KEYS[entry]}</kbd>
          </button>
        ))}
      </div>
      <label className="evr-verdict__critique">
        <span className="conn-sr">理由</span>
        <textarea value={critique} onChange={event => onCritique(event.target.value)} placeholder={placeholder} rows={2} data-testid="evr-critique" />
      </label>
      <div className="evr-verdict__actions">
        <button type="button" className="evr__btn evr__btn--quiet" onClick={() => onSave(false)}>保存</button>
        <button type="button" className="evr__btn evr__btn--primary" onClick={() => onSave(true)} data-testid="evr-save-next">保存并下一条</button>
      </div>
      {status && <p className="evr-verdict__status" role="status">{status}</p>}
    </div>
  );
}
