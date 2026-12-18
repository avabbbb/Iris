import { ChevronRight } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import '../../styles/connections.css';

/** `none` = no status to show (a row that is an entry point, not a link); the dot keeps its slot but is not drawn. */
export type ConnectionStatus = 'on' | 'off' | 'warn' | 'idle' | 'none';

interface ConnectionRowProps {
  name: ReactNode;
  /** One line: what the connection is doing right now. Always text, the dot never carries meaning alone. */
  state: ReactNode;
  status: ConnectionStatus;
  /** The row's single action (a `.conn-row__action` button). Omit when the disclosure is the only action. */
  action?: ReactNode;
  /** Progressive disclosure: explanation, steps, raw values. Stays in the DOM (hidden) so it is searchable. */
  details?: ReactNode;
  /** Label for the disclosure button when there is no separate action (it then renders as the row action). */
  detailsLabel?: string;
  /** Leading icon of the labelled disclosure button, like every other row action's. */
  detailsIcon?: ReactNode;
  language?: 'en' | 'zho';
  testId?: string;
  stateTestId?: string;
  stateProps?: Record<string, string>;
  defaultOpen?: boolean;
  headingLevel?: 2 | 3;
  /** Accessible name of the details chevron; defaults to 详情 / Details. */
  moreLabel?: string;
  /** Marks the row as the one being edited / selected. */
  current?: boolean;
}

/**
 * Hark-quiet connection row (DESIGN §17.11): status dot · name · one-line state · a single action.
 * Details are progressively disclosed in place. Used by Connections, Agent Assets, Skill Hub and Settings lists.
 */
export function ConnectionRow({
  name, state, status, action, details, detailsLabel, detailsIcon, language = 'zho', testId, stateTestId, stateProps,
  defaultOpen = false, headingLevel = 3, moreLabel, current = false,
}: ConnectionRowProps) {
  const [open, setOpen] = useState(defaultOpen);
  const detailsId = useId();
  const zh = language === 'zho';
  const Name = headingLevel === 2 ? 'h2' : 'h3';
  const flip = () => setOpen(v => !v);
  // The disclosure chevron always sits in the trailing column (col 4), so every row's chevron lines up and every
  // labelled button ends on the same edge (col 3). A labelled toggle (e.g. 「配置」) is the accessible control; its
  // chevron is a pointer-only twin of it.
  const chevron = (
    <button
      type="button"
      className="conn-row__more"
      aria-expanded={open}
      aria-controls={detailsId}
      aria-label={moreLabel || (zh ? '详情' : 'Details')}
      data-tip={detailsLabel ? undefined : (moreLabel || (zh ? '详情' : 'Details'))}
      {...(detailsLabel ? { tabIndex: -1, 'aria-hidden': true } : {})}
      onClick={flip}
    >
      <ChevronRight className="conn-row__chev" size={16} strokeWidth={1.75} aria-hidden="true" />
    </button>
  );
  const toggle = details ? (
    detailsLabel ? (
      <>
        <button
          type="button"
          className="conn-row__action conn-row__action--toggle"
          aria-expanded={open}
          aria-controls={detailsId}
          onClick={flip}
        >
          {detailsIcon}
          {detailsLabel}
        </button>
        {chevron}
      </>
    ) : chevron
  ) : null;
  return (
    <div className="conn-row" data-status={status} data-open={open ? 'true' : 'false'} data-current={current ? 'true' : undefined} data-testid={testId}>
      <div className="conn-row__main">
        <span className="conn-row__dot" aria-hidden="true" />
        <div className="conn-row__text">
          <Name className="conn-row__name">{name}</Name>
          <span className="conn-row__state" data-testid={stateTestId} {...stateProps}>{state}</span>
        </div>
        {action}
        {toggle}
      </div>
      {details ? (
        <div className="conn-row__details" id={detailsId} hidden={!open}>
          {details}
        </div>
      ) : null}
    </div>
  );
}
