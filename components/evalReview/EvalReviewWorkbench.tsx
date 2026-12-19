// 连接 → 评测 → 评测工作台：人工复核 Iris 对话轨迹（Hamel Husain 的 critique shadowing / 错误发现）。
// 每条轨迹只给一个二元结论（通过 / 不通过，看不出来就「无法判断」）加一段自由文字理由，可以选中文字在右侧写批注。
// 没有 1–5 分、没有维度打分表；失败模式由离线脚本从理由里归纳（annotations.jsonl → patterns.json）。
import { ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, Download, FileUp, Plus, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type {
  EvalAnnotation,
  EvalDimension,
  EvalFailureMode,
  EvalReviewBatch,
  EvalRoutingFact,
  EvalSpanNote,
  EvalStep,
  EvalTrace,
  EvalTraceSummary,
  EvalVerdict,
} from '../../types/evalTrace';
import { detectEvalReviewClient, type EvalReviewClient } from './evalReviewApi';
import { requirementRows, requirementSummary } from './traceRequirements';
import { displayStoreLocation } from '../../eval/review/shape.mjs';
import { VERDICT_LABELS, VerdictBar } from './VerdictBar';
import { GenLibraryView } from './GenLibraryView';
import { AnalysisView, ExperimentView } from './AnalysisView';
import type { EvalAnalysisData } from '../../types/evalAnalysis';
import type { GenLibraryClient } from './genLibraryApi';
import '../../styles/evalReview.css';

type View = 'queue' | 'trace' | 'progress' | 'analysis' | 'experiment' | 'gen';
const TAB_ORDER: View[] = ['queue', 'trace', 'progress', 'analysis', 'experiment', 'gen'];
const TAB_LABELS: Record<View, string> = { queue: '队列', trace: '轨迹', progress: '进度', analysis: '分析', experiment: '实验', gen: '生成' };
const SUBTITLES: Partial<Record<View, string>> = {
  gen: '逐个看已经生成的图片和视频，对照任务给「通过 / 不通过」并写下理由；同组的两个版本也可以匿名两两比较。',
  analysis: '评测本身靠不靠得住：多少真的检查过、检查能不能发现注入的故障、失败分在哪一层。',
  experiment: '同一批任务换一个开关跑几遍，比较各臂。计划只估算 token，不发任何请求。',
};

export const DIMENSION_LABELS: Record<EvalDimension, string> = {
  skill_routing: '技能路由',
  precision_recall: '找全找准',
  semantic: '语义理解',
  aesthetics: '审美',
  instruction_following: '指令遵循',
};
const REVIEWER_KEY = 'iris.evalReview.reviewer';
/** Annotations written by the offline suggestion script carry this reviewer; their spans are suggestions. */
export const AGENT_REVIEWER = 'agent';

function readReviewer(): string {
  try { return localStorage.getItem(REVIEWER_KEY) || '我'; } catch { return '我'; }
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.isContentEditable));
}

function short(text: string, max = 90): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

function newId(): string {
  return `n_${Math.random().toString(36).slice(2, 10)}`;
}

// ---------------------------------------------------------------- shell
export function EvalReviewWorkbench({ onClose, initialClient, initialGenClient, initialView = 'queue' }: {
  onClose?: () => void;
  initialClient?: EvalReviewClient;
  /** The 生成 queue's library client (tests); detected on first open otherwise. */
  initialGenClient?: GenLibraryClient;
  initialView?: View;
}) {
  const [client, setClient] = useState<EvalReviewClient | null>(initialClient ?? null);
  const [traces, setTraces] = useState<EvalTraceSummary[]>([]);
  const [annotations, setAnnotations] = useState<EvalAnnotation[]>([]);
  const [batches, setBatches] = useState<EvalReviewBatch[]>([]);
  const [patterns, setPatterns] = useState<EvalFailureMode[] | null>(null);
  const [storeLabel, setStoreLabel] = useState('');
  const [view, setView] = useState<View>(initialView);
  const [batchId, setBatchId] = useState<string | 'all'>('all');
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [analysis, setAnalysis] = useState<EvalAnalysisData | null>(null);
  // Unsaved drafts, one per trace id: switching traces never carries one trace's verdict / critique into another.
  const drafts = useRef(new Map<string, TraceDraft>());
  const reviewer = useMemo(readReviewer, []);

  const reload = useCallback(async (active: EvalReviewClient) => {
    setLoading(true);
    try {
      const [info, list, notes, groups, modes] = await Promise.all([active.info(), active.listTraces(), active.listAnnotations(), active.listBatches(), active.readPatterns()]);
      setTraces(list);
      setAnnotations(notes);
      setBatches(groups);
      setPatterns(modes);
      setStoreLabel(info?.kind === 'langfuse' ? `Langfuse · ${displayStoreLocation(info.location)}` : active.mode === 'dev' ? '本地文件' : '本浏览器');
      // Default to the newest batch that still has traces here (an imported file may not carry older batches' traces).
      const known = new Set(list.map(trace => trace.id));
      const usable = groups.filter(group => group.traceIds.some(id => known.has(id)));
      setBatchId(current => (current === 'all' && usable.length ? usable[usable.length - 1].id : current));
      setError('');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const active = client ?? await detectEvalReviewClient();
      if (!alive) return;
      if (!client) setClient(active);
      await reload(active);
    })();
    return () => { alive = false; };
  }, [client, reload]);

  // 分析 / 实验 read offline files: fetched when one of those tabs opens, again on every visit (scripts may have rerun).
  useEffect(() => {
    if (!client || (view !== 'analysis' && view !== 'experiment')) return;
    let alive = true;
    void (client.readAnalysis?.() ?? Promise.resolve(null))
      .then(data => { if (alive) setAnalysis(data); })
      .catch(failure => { if (alive) setError(failure instanceof Error ? failure.message : String(failure)); });
    return () => { alive = false; };
  }, [client, view]);

  const mine = useMemo(() => new Map(annotations.filter(row => row.reviewer === reviewer).map(row => [row.traceId, row])), [annotations, reviewer]);
  const suggestions = useMemo(() => new Map(annotations.filter(row => row.reviewer === AGENT_REVIEWER).map(row => [row.traceId, row])), [annotations]);
  const batch = batches.find(entry => entry.id === batchId) ?? null;
  const queue = useMemo(() => {
    if (!batch) return traces;
    const byId = new Map(traces.map(trace => [trace.id, trace]));
    return batch.traceIds.map(id => byId.get(id)).filter((trace): trace is EvalTraceSummary => Boolean(trace));
  }, [batch, traces]);
  const hasMock = traces.some(trace => trace.source === 'mock');

  const open = (id: string) => { setCurrentId(id); setView('trace'); };
  const addBatch = async () => {
    if (!client) return;
    try {
      const created = await client.createBatch(20);
      setBatches(list => [...list, created]);
      setBatchId(created.id);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  };
  const saveAnnotation = async (annotation: EvalAnnotation) => {
    if (!client) return null;
    const saved = await client.saveAnnotation(annotation);
    setAnnotations(list => [...list.filter(row => !(row.traceId === saved.traceId && row.reviewer === saved.reviewer)), saved]);
    return saved;
  };
  const exportJsonl = async () => {
    if (!client) return;
    const text = await client.exportAnnotations();
    const url = URL.createObjectURL(new Blob([text], { type: 'application/x-ndjson' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'annotations.jsonl';
    link.click();
    URL.revokeObjectURL(url);
  };
  const importFile = async (file: File) => {
    if (!client?.importTraces) return;
    const count = client.importTraces(await file.text());
    if (!count) setError('文件里没有可用的轨迹（需要 iris.eval-trace/1 的 JSONL）');
    await reload(client);
  };

  const index = currentId ? queue.findIndex(trace => trace.id === currentId) : -1;
  const step = (delta: number) => {
    if (!queue.length) return;
    const next = queue[(Math.max(index, 0) + delta + queue.length) % queue.length];
    setCurrentId(next.id);
  };

  return (
    <section className="evr" data-testid="eval-review-workbench" aria-labelledby="evr-title">
      <header className="evr__head">
        {onClose && (
          <button type="button" className="evr__back" onClick={onClose} aria-label="返回连接">
            <ArrowLeft size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
        <div className="evr__titles">
          <h1 id="evr-title" className="evr__title">评测工作台</h1>
          <p className="evr__sub">{SUBTITLES[view]
            ? SUBTITLES[view]
            : <>逐条看 Iris 的完整轨迹，给「通过 / 不通过」并写下理由。{storeLabel && <span className="evr__store">数据：{storeLabel}</span>}</>}</p>
        </div>
        <div className="evr__tabs" role="tablist" aria-label="评测视图">
          {TAB_ORDER.map(entry => (
            <button
              key={entry}
              type="button"
              role="tab"
              aria-selected={view === entry}
              className="evr__tab"
              data-testid={`evr-tab-${entry}`}
              disabled={entry === 'trace' && !queue.length}
              onClick={() => { if (entry === 'trace' && !currentId && queue[0]) setCurrentId(queue[0].id); setView(entry); }}
            >
              {TAB_LABELS[entry]}
            </button>
          ))}
        </div>
      </header>

      {hasMock && (view === 'queue' || view === 'trace' || view === 'progress') && (
        <p className="evr__mocknote" role="note" data-testid="evr-mock-banner">
          <strong>示例数据</strong> · 回放的是手写的 mock 回复，不是 Iris 的真实输出；真实轨迹要用真实模型跑过才有。
        </p>
      )}
      {error && view !== 'gen' && <p className="evr__error" role="alert">{error}</p>}

      {view === 'gen' ? (
        <GenLibraryView initialClient={initialGenClient} reviewer={reviewer} />
      ) : view === 'analysis' ? (
        <AnalysisView data={analysis} devServer={client?.mode === 'dev'} />
      ) : view === 'experiment' ? (
        <ExperimentView data={analysis} devServer={client?.mode === 'dev'} />
      ) : loading && !traces.length ? (
        <p className="evr__muted">正在读取轨迹…</p>
      ) : !traces.length ? (
        <EmptyState client={client} onImport={importFile} />
      ) : view === 'queue' ? (
        <QueueView
          queue={queue}
          batches={batches}
          batchId={batchId}
          onBatch={setBatchId}
          onAddBatch={addBatch}
          mine={mine}
          onOpen={open}
          onExport={exportJsonl}
          batch={batch}
        />
      ) : view === 'trace' && currentId ? (
        <TraceReview
          key={currentId}
          client={client}
          traceId={currentId}
          position={index >= 0 ? `${index + 1} / ${queue.length}` : ''}
          reviewer={reviewer}
          existing={mine.get(currentId) ?? null}
          suggestion={suggestions.get(currentId) ?? null}
          draft={drafts.current.get(currentId) ?? null}
          onDraft={(id, draft) => { if (draft) drafts.current.set(id, draft); else drafts.current.delete(id); }}
          batchId={batch?.id}
          onSave={saveAnnotation}
          onPrev={() => step(-1)}
          onNext={() => step(1)}
        />
      ) : (
        <ProgressView traces={traces} batches={batches} annotations={annotations} reviewer={reviewer} patterns={patterns} />
      )}
    </section>
  );
}

function EmptyState({ client, onImport }: { client: EvalReviewClient | null; onImport: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="evr__empty" data-testid="evr-empty">
      <p><strong>还没有轨迹。</strong></p>
      {client?.mode === 'dev' ? (
        <p>在 Iris 仓库里运行 <code className="evr__code">npm run eval:review:seed</code> 生成一批示例轨迹（mock，不花钱），刷新后就能复核。</p>
      ) : (
        <>
          <p>导入一个 traces.jsonl（由 <code className="evr__code">npm run eval:review:seed</code> 或 <code className="evr__code">eval-chat --traces</code> 生成），批注只存在这个浏览器里，可随时导出。</p>
          <input ref={input} type="file" accept=".jsonl,application/x-ndjson,application/json" hidden onChange={event => { const file = event.target.files?.[0]; if (file) onImport(file); }} />
          <button type="button" className="evr__btn" onClick={() => input.current?.click()}><FileUp size={14} aria-hidden="true" />导入 traces.jsonl</button>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- queue
function verdictOf(annotation?: EvalAnnotation | null): EvalVerdict | 'todo' {
  return annotation?.verdict ?? 'todo';
}

function QueueView({ queue, batches, batchId, onBatch, onAddBatch, mine, onOpen, onExport, batch }: {
  queue: EvalTraceSummary[];
  batches: EvalReviewBatch[];
  batchId: string;
  onBatch: (id: string) => void;
  onAddBatch: () => void;
  mine: Map<string, EvalAnnotation>;
  onOpen: (id: string) => void;
  onExport: () => void;
  batch: EvalReviewBatch | null;
}) {
  const [dimension, setDimension] = useState<EvalDimension | 'all'>('all');
  const [family, setFamily] = useState('all');
  const [onlyTodo, setOnlyTodo] = useState(false);
  const families = useMemo(() => [...new Set(queue.map(trace => trace.family))].sort(), [queue]);
  const reasons = useMemo(() => new Map((batch?.picks ?? []).map(pick => [pick.traceId, pick.reason])), [batch]);
  const rows = queue.filter(trace => (dimension === 'all' || trace.dimensions.includes(dimension))
    && (family === 'all' || trace.family === family)
    && (!onlyTodo || !mine.has(trace.id)));
  const done = queue.filter(trace => mine.has(trace.id)).length;
  return (
    <div className="evr-queue" data-testid="evr-queue">
      <div className="evr-toolbar">
        <label className="evr-field">
          <span>批次</span>
          <select value={batchId} onChange={event => onBatch(event.target.value)} data-testid="evr-batch-select">
            {batches.map((entry, index) => <option key={entry.id} value={entry.id}>第 {index + 1} 批 · {entry.traceIds.length} 条</option>)}
            <option value="all">全部轨迹</option>
          </select>
        </label>
        <label className="evr-field">
          <span>维度</span>
          <select value={dimension} onChange={event => setDimension(event.target.value as EvalDimension | 'all')} data-testid="evr-dimension-select">
            <option value="all">全部</option>
            {(Object.keys(DIMENSION_LABELS) as EvalDimension[]).map(key => <option key={key} value={key}>{DIMENSION_LABELS[key]}</option>)}
          </select>
        </label>
        <label className="evr-field">
          <span>任务族</span>
          <select value={family} onChange={event => setFamily(event.target.value)}>
            <option value="all">全部</option>
            {families.map(key => <option key={key} value={key}>{key}</option>)}
          </select>
        </label>
        <label className="evr-check">
          <input type="checkbox" checked={onlyTodo} onChange={event => setOnlyTodo(event.target.checked)} />
          <span>只看未复核</span>
        </label>
        <span className="evr-toolbar__spacer" />
        <span className="evr-count" data-testid="evr-queue-count">已复核 {done} / {queue.length}</span>
        <button type="button" className="evr__btn" onClick={onAddBatch} data-testid="evr-add-batch"><Plus size={14} aria-hidden="true" />再抽一批</button>
        <button type="button" className="evr__btn evr__btn--quiet" onClick={onExport} data-tip="导出 annotations.jsonl"><Download size={14} aria-hidden="true" />导出</button>
      </div>
      {batch && (
        <p className="evr__muted evr-queue__note">这一批：{batch.picks.filter(pick => pick.reason === 'cluster').length} 条是各类代表，{batch.picks.filter(pick => pick.reason === 'random').length} 条随机抽取。</p>
      )}
      <ol className="evr-list" data-testid="evr-queue-list">
        {rows.map(trace => {
          const verdict = verdictOf(mine.get(trace.id));
          return (
            <li key={trace.id}>
              <button type="button" className="evr-item" data-verdict={verdict} onClick={() => onOpen(trace.id)} data-testid="evr-queue-item">
                <span className="evr-item__dot" aria-hidden="true" />
                <span className="evr-item__text">
                  <span className="evr-item__title">{trace.title || trace.taskId}</span>
                  <span className="evr-item__meta">{short(trace.instruction, 120)}</span>
                </span>
                <span className="evr-item__tags">
                  <span className="evr-tag">{trace.family}</span>
                  {trace.source === 'mock' && <span className="evr-tag evr-tag--mock">示例</span>}
                  {reasons.get(trace.id) === 'cluster' && <span className="evr-tag">代表</span>}
                  {trace.checksFailed > 0 && <span className="evr-tag evr-tag--warn">{trace.checksFailed} 项检查未过</span>}
                  {(trace.status === 'pending' || trace.status === 'unknown') && <span className="evr-tag evr-tag--pending" data-testid="evr-tag-not-evaluated">未完成评测</span>}
                  {trace.status === 'blocked' && <span className="evr-tag evr-tag--pending">受阻</span>}
                </span>
                <span className="evr-item__verdict">{verdict === 'todo' ? '未复核' : VERDICT_LABELS[verdict]}</span>
              </button>
            </li>
          );
        })}
      </ol>
      {!rows.length && <p className="evr__muted">没有符合筛选条件的轨迹。</p>}
    </div>
  );
}

// ---------------------------------------------------------------- trace
interface PendingSelection { stepId: string; quote: string; start: number; end: number; top: number }

function TraceReview({ client, traceId, position, reviewer, existing, suggestion, batchId, onSave, onPrev, onNext, draft, onDraft }: {
  client: EvalReviewClient | null;
  traceId: string;
  position: string;
  reviewer: string;
  existing: EvalAnnotation | null;
  suggestion: EvalAnnotation | null;
  batchId?: string;
  onSave: (annotation: EvalAnnotation) => Promise<(EvalAnnotation & { syncError?: string }) | null>;
  onPrev: () => void;
  onNext: () => void;
  draft?: TraceDraft | null;
  onDraft?: (traceId: string, draft: TraceDraft | null) => void;
}) {
  const [trace, setTrace] = useState<EvalTrace | null>(null);
  const initial = initialDraft(traceId, existing, suggestion, draft ?? null);
  const [verdict, setVerdict] = useState<EvalVerdict | null>(initial.verdict);
  const [critique, setCritique] = useState(initial.critique);
  const [spans, setSpans] = useState<EvalSpanNote[]>(initial.spans);
  const [draftFor, setDraftFor] = useState(traceId);
  // Same component reused for another trace (no remount): reset to that trace's own draft before rendering it.
  if (draftFor !== traceId) {
    setDraftFor(traceId);
    setVerdict(initial.verdict);
    setCritique(initial.critique);
    setSpans(initial.spans);
  }
  useEffect(() => {
    if (draftFor === traceId) onDraft?.(traceId, { verdict, critique, spans });
  }, [draftFor, traceId, verdict, critique, spans, onDraft]);
  const [pending, setPending] = useState<PendingSelection | null>(null);
  const [status, setStatus] = useState('');
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    void client?.getTrace(traceId).then(result => { if (alive) setTrace(result); });
    return () => { alive = false; };
  }, [client, traceId]);

  const save = useCallback(async (andNext: boolean) => {
    if (!verdict) { setStatus('先选「通过 / 不通过 / 无法判断」'); return; }
    const saved = await onSave({
      schema: 'iris.eval-annotation/1', traceId, verdict, critique, reviewer,
      spans: spans.filter(span => !span.suggested || span.status !== 'open'),
      timestamp: new Date().toISOString(), ...(batchId ? { batchId } : {}),
    }).catch(failure => { setStatus(failure instanceof Error ? failure.message : String(failure)); return null; });
    if (!saved) return;
    onDraft?.(traceId, null);
    setStatus(saved.syncError ? `已保存在本地；同步到 Langfuse 失败：${saved.syncError}` : '已保存');
    if (andNext) onNext();
  }, [verdict, critique, spans, reviewer, traceId, batchId, onSave, onNext, onDraft]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === 'p') setVerdict('pass');
      else if (key === 'f') setVerdict('fail');
      else if (key === 'u') setVerdict('unknown');
      else if (key === 'j' || event.key === 'ArrowRight') onNext();
      else if (key === 'k' || event.key === 'ArrowLeft') onPrev();
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onNext, onPrev]);

  const captureSelection = (event?: { target: EventTarget | null }) => {
    // The 「批注这段」 button sits inside the body: its own mouseup must not re-capture the selection.
    if ((event?.target as HTMLElement | null)?.closest?.('.evr-annotate')) return;
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || !bodyRef.current) { setPending(null); return; }
    const range = selection.getRangeAt(0);
    const host = (range.commonAncestorContainer instanceof Element ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement)?.closest<HTMLElement>('[data-step-text]');
    const quote = selection.toString().trim();
    if (!host || !quote || !bodyRef.current.contains(host)) { setPending(null); return; }
    const full = host.textContent ?? '';
    const start = full.indexOf(quote);
    const box = range.getBoundingClientRect();
    const frame = bodyRef.current.getBoundingClientRect();
    setPending({ stepId: host.dataset.stepText!, quote: quote.slice(0, 600), start: Math.max(start, 0), end: Math.max(start, 0) + quote.length, top: box.top - frame.top });
  };

  const addNote = () => {
    if (!pending) return;
    setSpans(list => (list.some(span => span.stepId === pending.stepId && span.quote === pending.quote && span.status !== 'dismissed')
      ? list
      : [...list, { id: newId(), stepId: pending.stepId, quote: pending.quote, start: pending.start, end: pending.end, note: '' }]));
    setPending(null);
    window.getSelection()?.removeAllRanges();
  };

  if (!trace) return <p className="evr__muted">正在打开轨迹…</p>;
  const quoted = new Map<string, EvalSpanNote[]>();
  for (const span of spans) if (span.status !== 'dismissed') quoted.set(span.stepId, [...(quoted.get(span.stepId) ?? []), span]);

  return (
    <div className="evr-trace" data-testid="evr-trace">
      <TraceFacts trace={trace} position={position} onPrev={onPrev} onNext={onNext} />
      <div className="evr-trace__grid">
        <div className="evr-trace__body" ref={bodyRef} onMouseUp={event => captureSelection(event)} onTouchEnd={event => captureSelection(event)} data-testid="evr-trace-body">
          {trace.priorTurns.length > 0 && <p className="evr-sep">之前的对话</p>}
          {trace.priorTurns.map((turn, index) => (
            <Bubble key={`p${index}`} prior role={turn.role === 'user' ? 'user' : 'iris'} label={turn.role === 'user' ? '用户' : 'Iris'} stepId={`prior${index + 1}`} text={turn.text} marks={quoted.get(`prior${index + 1}`)} />
          ))}
          <p className="evr-sep">这一轮</p>
          <Bubble role="user" label="用户" stepId="task" text={trace.task.instruction} marks={quoted.get('task')} />
          {trace.steps.map(step => <StepView key={step.id} step={step} marks={quoted.get(step.id)} mock={trace.source === 'mock'} />)}
          <CanvasDiff trace={trace} />
          {pending && (
            <button type="button" className="evr-annotate" style={{ top: Math.max(pending.top - 36, 0) }} onMouseDown={event => event.preventDefault()} onClick={addNote} data-testid="evr-add-note">
              <Plus size={13} aria-hidden="true" />批注这段
            </button>
          )}
        </div>
        <aside className="evr-margin" aria-label="批注" data-testid="evr-margin">
          <h2 className="evr-margin__title">批注</h2>
          {!spans.filter(span => span.status !== 'dismissed').length && <p className="evr__muted">选中左侧任意文字，点「批注这段」，在这里写下你看到的问题。</p>}
          {spans.map(span => span.status === 'dismissed' ? null : (
            <NoteCard
              key={span.id}
              span={span}
              onChange={note => setSpans(list => list.map(entry => (entry.id === span.id ? { ...entry, note } : entry)))}
              onRemove={() => setSpans(list => list.filter(entry => entry.id !== span.id))}
              onAccept={() => setSpans(list => list.map(entry => (entry.id === span.id ? { ...entry, status: 'accepted' } : entry)))}
              onDismiss={() => setSpans(list => list.map(entry => (entry.id === span.id ? { ...entry, status: 'dismissed' } : entry)))}
            />
          ))}
        </aside>
      </div>
      <VerdictBar
        verdict={verdict}
        onVerdict={setVerdict}
        critique={critique}
        onCritique={setCritique}
        onSave={andNext => void save(andNext)}
        status={status}
        placeholder="理由：哪里好、哪里不对、用户会怎么想。写具体的，后面会据此归纳失败类型。"
      />
    </div>
  );
}

function mergeSuggestions(own: EvalSpanNote[], suggested: EvalSpanNote[]): EvalSpanNote[] {
  const seen = new Set(own.map(span => span.id));
  return [...own, ...suggested.filter(span => !seen.has(span.id)).map(span => ({ ...span, suggested: true, status: 'open' as const }))];
}

function NoteCard({ span, onChange, onRemove, onAccept, onDismiss }: { span: EvalSpanNote; onChange: (note: string) => void; onRemove: () => void; onAccept: () => void; onDismiss: () => void }) {
  const suggestedOpen = span.suggested && span.status === 'open';
  return (
    <div className="evr-note" data-suggested={span.suggested ? 'true' : undefined} data-testid={span.suggested ? 'evr-note-suggested' : 'evr-note'}>
      {span.suggested && <span className="evr-note__badge">{suggestedOpen ? '建议' : '建议 · 已采纳'}</span>}
      <blockquote className="evr-note__quote">{short(span.quote, 160)}</blockquote>
      {suggestedOpen ? (
        <>
          <p className="evr-note__text">{span.note}</p>
          <div className="evr-note__actions">
            <button type="button" className="evr__btn evr__btn--small" onClick={onAccept}>采纳</button>
            <button type="button" className="evr__btn evr__btn--small evr__btn--quiet" onClick={onDismiss}>忽略</button>
          </div>
        </>
      ) : (
        <div className="evr-note__edit">
          <textarea value={span.note} onChange={event => onChange(event.target.value)} rows={2} placeholder="这段有什么问题？" aria-label="批注内容" />
          <button type="button" className="evr-note__remove" onClick={onRemove} aria-label="删除批注"><X size={13} aria-hidden="true" /></button>
        </div>
      )}
    </div>
  );
}

export interface TraceDraft { verdict: EvalVerdict | null; critique: string; spans: EvalSpanNote[] }

/** The draft a trace opens with: its own unsaved draft, else this reviewer's saved annotation of that same trace. */
export function initialDraft(traceId: string, existing: EvalAnnotation | null, suggestion: EvalAnnotation | null, draft: TraceDraft | null): TraceDraft {
  if (draft) return draft;
  const own = existing && existing.traceId === traceId ? existing : null;
  const hint = suggestion && suggestion.traceId === traceId ? suggestion : null;
  return { verdict: own?.verdict ?? null, critique: own?.critique ?? '', spans: mergeSuggestions(own?.spans ?? [], hint?.spans ?? []) };
}

/** 预期 X / 实际 Y / 多读 / 漏读, as plain words. `[]` declared means "load none". */
function routingLine(fact: EvalRoutingFact, noun: string): string {
  const list = (items: string[]) => items.join('、') || '无';
  const declared = fact.declared ?? fact.expected.length > 0;
  if (!declared) return `任务没声明预期${noun}；实际 ${list(fact.loaded)}`;
  const parts = [`预期 ${list(fact.expected)}`, `实际 ${list(fact.loaded)}`];
  if (fact.unexpected.length) parts.push(`多读 ${fact.unexpected.join('、')}`);
  if (fact.missing.length) parts.push(`漏读 ${fact.missing.join('、')}`);
  if (fact.optional?.length) parts.push(`可读可不读 ${fact.optional.join('、')}`);
  return parts.join(' / ');
}

function TraceFacts({ trace, position, onPrev, onNext }: { trace: EvalTrace; position: string; onPrev: () => void; onNext: () => void }) {
  const { facts } = trace;
  const { kept, broken, decidable, human } = requirementSummary(requirementRows(trace));
  return (
    <header className="evr-facts" data-testid="evr-facts">
      <div className="evr-facts__top">
        <div className="evr-facts__task">
          <h2 className="evr-facts__title">{trace.task.title || trace.task.id}</h2>
          <p className="evr-facts__meta">
            <span className="evr-tag">{trace.task.family}</span>
            {trace.source === 'mock' ? <span className="evr-tag evr-tag--mock">示例 · mock 回放{trace.variant ? `（${trace.variant}）` : ''}</span> : <span className="evr-tag">真实运行{trace.model ? ` · ${trace.model}` : ''}</span>}
            {trace.task.dimensions.map(dim => <span key={dim} className="evr-tag evr-tag--dim">{DIMENSION_LABELS[dim]}</span>)}
          </p>
        </div>
        <div className="evr-facts__nav">
          <button type="button" className="evr__icon" onClick={onPrev} aria-label="上一条（K）" data-tip="上一条（K）"><ChevronLeft size={16} aria-hidden="true" /></button>
          <span className="evr-count">{position}</span>
          <button type="button" className="evr__icon" onClick={onNext} aria-label="下一条（J）" data-tip="下一条（J）"><ChevronRight size={16} aria-hidden="true" /></button>
        </div>
      </div>
      <dl className="evr-facts__grid">
        <div><dt>技能</dt><dd>{routingLine(facts.skills, '技能')}</dd></div>
        {facts.toolGroups && <div><dt>工具族</dt><dd>{routingLine(facts.toolGroups, '工具族')}</dd></div>}
        <div><dt>任务要求</dt><dd>代码能判断的 {decidable} 条里做到 {kept} 条{broken.length ? `，没做到 ${broken.length} 条` : ''}；另有 {human} 条要人看</dd></div>
        <div><dt>工具调用</dt><dd>{facts.toolCalls.total} 次{facts.toolCalls.failed ? `，失败 ${facts.toolCalls.failed} 次` : ''}{facts.toolCalls.problems.length ? `：${facts.toolCalls.problems.join('；')}` : ''}</dd></div>
        <div><dt>花费</dt><dd>提交 {facts.spend.submitted} 次付费运行{facts.spend.unapproved ? `，${facts.spend.unapproved} 次未经批准被拦下` : ''}</dd></div>
      </dl>
      {(trace.verdict?.status === 'pending' || trace.verdict?.status === 'unknown') && (
        <p className="evr-analysis__line" data-testid="evr-trace-not-evaluated">
          <span className="evr-tag evr-tag--pending">未完成评测</span>
          还有 {(trace.verdict.counts.pending ?? 0) + (trace.verdict.counts.unknown ?? 0)} 个必过项要 Judge 或人检查（{trace.verdict.items.filter(item => item.status === 'pending' || item.status === 'unknown').map(item => item.label).slice(0, 3).join('、')}），代码检查全过也不算通过。
        </p>
      )}
      {broken.length > 0 && (
        <ul className="evr-facts__broken" aria-label="没做到的要求">
          {broken.map(entry => <li key={entry.id}><strong>{entry.label}</strong>{entry.detail ? `：${entry.detail}` : ''}</li>)}
        </ul>
      )}
    </header>
  );
}

function Highlighted({ text, marks }: { text: string; marks?: EvalSpanNote[] }) {
  if (!marks?.length) return <>{text}</>;
  const ranges = marks
    .map(mark => { const start = text.indexOf(mark.quote); return start >= 0 ? { start, end: start + mark.quote.length, suggested: Boolean(mark.suggested && mark.status === 'open') } : null; })
    .filter((range): range is { start: number; end: number; suggested: boolean } => Boolean(range))
    .sort((a, b) => a.start - b.start);
  const parts: ReactNode[] = [];
  let at = 0;
  ranges.forEach((range, index) => {
    if (range.start < at) return;
    parts.push(text.slice(at, range.start));
    parts.push(<mark key={index} className="evr-mark" data-suggested={range.suggested ? 'true' : undefined}>{text.slice(range.start, range.end)}</mark>);
    at = range.end;
  });
  parts.push(text.slice(at));
  return <>{parts}</>;
}

/** One chat turn, drawn the way Iris's own chat draws it: the user's words in the user bubble, Iris's as plain text, the role a muted label. */
function Bubble({ role, label, stepId, text, marks, prior = false }: { role: 'user' | 'iris'; label: string; stepId: string; text: string; marks?: EvalSpanNote[]; prior?: boolean }) {
  return (
    <div className="evr-step" data-role={role} data-prior={prior ? 'true' : undefined}>
      <span className="evr-step__role">{label}</span>
      <div className="evr-step__text" data-step-text={stepId}><Highlighted text={text} marks={marks} /></div>
    </div>
  );
}

function Collapsible({ label, children, defaultOpen = false }: { label: string; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="evr-collapse" data-open={open ? 'true' : 'false'}>
      <button type="button" className="evr-collapse__toggle" aria-expanded={open} onClick={() => setOpen(value => !value)}>
        <ChevronDown size={13} aria-hidden="true" className="evr-collapse__chev" />{label}
      </button>
      {open && children}
    </div>
  );
}

function jsonText(value: unknown): string {
  try { return JSON.stringify(value, null, 2); } catch { return String(value); }
}

function StepView({ step, marks, mock }: { step: EvalStep; marks?: EvalSpanNote[]; mock: boolean }) {
  if (step.kind === 'message') return <Bubble role="iris" label="Iris" stepId={step.id} text={step.text} marks={marks} />;
  if (step.kind === 'card') {
    return (
      <div className="evr-step" data-role="iris">
        <span className="evr-step__role">Iris · {step.cardKind === 'table' ? '表格卡' : step.cardKind === 'prompt' ? '提示词卡' : step.cardKind === 'file' ? '文件卡' : '卡片'}{step.title ? ` · ${step.title}` : ''}</span>
        <pre className="evr-step__card" data-step-text={step.id}><Highlighted text={step.body} marks={marks} /></pre>
      </div>
    );
  }
  if (step.kind === 'tool_call') {
    const result = jsonText(step.result);
    return (
      <div className="evr-step" data-role="tool" data-ok={step.ok ? 'true' : 'false'}>
        <span className="evr-step__role">工具调用</span>
        <p className="evr-tool__name"><code>{step.name}</code>{!step.ok && <span className="evr-tag evr-tag--warn">失败{step.errorCode ? ` · ${step.errorCode}` : ''}</span>}{step.offline && <span className="evr-tag">评测里离线</span>}{step.simulated && <span className="evr-tag">评测里未执行</span>}</p>
        <Collapsible label="参数"><pre className="evr-json">{jsonText(step.args)}</pre></Collapsible>
        <div className="evr-step__result" data-role="result">
          {result.length > 240 ? <Collapsible label={`结果（${result.length} 字）`}><pre className="evr-json">{result}</pre></Collapsible> : <pre className="evr-json evr-json--inline">{result}</pre>}
        </div>
      </div>
    );
  }
  if (step.kind === 'spend') {
    return (
      <div className="evr-step" data-role="spend">
        <span className="evr-step__role">花费事件</span>
        <p className="evr-step__line">{step.status === 'refused' ? '付费运行被拦下' : `付费运行 · ${step.status}`}{step.nodeId ? ` · 节点 ${step.nodeId}` : ''} · {step.approved ? '有用户批准' : '没有用户批准'}{step.note ? `（${step.note}）` : ''}</p>
      </div>
    );
  }
  const media = step.media;
  return (
    <div className="evr-step" data-role="media">
      <span className="evr-step__role">{media.kind === 'video' ? '生成的视频' : '生成的图片'}{media.title ? ` · ${media.title}` : ''}</span>
      {media.url && !media.placeholder ? (
        media.kind === 'video'
          ? <video className="evr-media" src={media.url} controls preload="metadata" />
          : <img className="evr-media" src={media.url} alt={media.title || '生成的图片'} loading="lazy" />
      ) : (
        <div className="evr-media evr-media--placeholder" role="img" aria-label="占位：没有真实生成">
          {mock ? '示例：mock 回放不会真的生成，这里只是占位' : '评测环境没有调用真实服务商，这里只是占位'}
        </div>
      )}
    </div>
  );
}

function CanvasDiff({ trace }: { trace: EvalTrace }) {
  const { diff, before, after } = trace.canvas;
  const empty = !diff.added.length && !diff.removed.length && !diff.changed.length && !diff.connectionsAdded && !diff.connectionsRemoved;
  return (
    <div className="evr-step" data-role="canvas" data-testid="evr-canvas-diff">
      <span className="evr-step__role">画布前后</span>
      <p className="evr-step__line">之前 {before.nodeCount} 个节点 → 之后 {after.nodeCount} 个{diff.revisionBefore !== null && diff.revisionAfter !== null ? `（版本 ${diff.revisionBefore} → ${diff.revisionAfter}）` : ''}{empty ? '；画布没有变化' : ''}</p>
      {!empty && (
        <ul className="evr-diff">
          {diff.added.map(node => <li key={`a${node.id}`} data-change="added">新增 {node.type} · {node.title || node.id}{node.prompt ? `：${short(node.prompt, 80)}` : ''}</li>)}
          {diff.removed.map(node => <li key={`r${node.id}`} data-change="removed">删除 {node.type} · {node.title || node.id}</li>)}
          {diff.changed.map(node => <li key={`c${node.id}`} data-change="changed">修改 {node.title || node.id}：{node.fields.join('、')}</li>)}
          {diff.connectionsAdded > 0 && <li data-change="added">新增连线 {diff.connectionsAdded} 条</li>}
          {diff.connectionsRemoved > 0 && <li data-change="removed">删除连线 {diff.connectionsRemoved} 条</li>}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- progress
function ProgressView({ traces, batches, annotations, reviewer, patterns }: {
  traces: EvalTraceSummary[];
  batches: EvalReviewBatch[];
  annotations: EvalAnnotation[];
  reviewer: string;
  patterns: EvalFailureMode[] | null;
}) {
  const mine = annotations.filter(row => row.reviewer === reviewer);
  const inBatches = new Set(batches.flatMap(batch => batch.traceIds));
  const counts = { pass: 0, fail: 0, unknown: 0 } as Record<EvalVerdict, number>;
  for (const row of mine) counts[row.verdict] += 1;
  const byVerdict = new Map(mine.map(row => [row.traceId, row.verdict]));
  const families = [...new Set(traces.map(trace => trace.family))].sort();
  const coverage = families.map(family => {
    const list = traces.filter(trace => trace.family === family);
    return {
      family,
      total: list.length,
      batched: list.filter(trace => inBatches.has(trace.id)).length,
      reviewed: list.filter(trace => byVerdict.has(trace.id)).length,
      failed: list.filter(trace => byVerdict.get(trace.id) === 'fail').length,
    };
  });
  const dims = (Object.keys(DIMENSION_LABELS) as EvalDimension[]).map(dim => {
    const list = traces.filter(trace => trace.dimensions.includes(dim));
    return { dim, total: list.length, reviewed: list.filter(trace => byVerdict.has(trace.id)).length, failed: list.filter(trace => byVerdict.get(trace.id) === 'fail').length };
  });
  return (
    <div className="evr-progress" data-testid="evr-progress">
      <div className="evr-stats">
        <div className="evr-stat"><span className="evr-stat__num">{mine.length}</span><span className="evr-stat__label">已复核（共 {inBatches.size} 条在批次里，{traces.length} 条轨迹）</span></div>
        <div className="evr-stat" data-verdict="pass"><span className="evr-stat__num">{counts.pass}</span><span className="evr-stat__label">通过</span></div>
        <div className="evr-stat" data-verdict="fail"><span className="evr-stat__num">{counts.fail}</span><span className="evr-stat__label">不通过</span></div>
        <div className="evr-stat" data-verdict="unknown"><span className="evr-stat__num">{counts.unknown}</span><span className="evr-stat__label">无法判断</span></div>
      </div>

      <section className="evr-panel" aria-labelledby="evr-modes">
        <h2 id="evr-modes" className="evr-panel__title">失败类型</h2>
        {patterns?.length ? (
          <ol className="evr-modes">
            {patterns.map(mode => (
              <li key={mode.id}><strong>{mode.name}</strong><span className="evr-count">{mode.traceIds.length} 条</span>{mode.description && <p className="evr__muted">{mode.description}</p>}</li>
            ))}
          </ol>
        ) : (
          <p className="evr__muted">还没有归纳出失败类型。复核完一批后导出 annotations.jsonl（<code className="evr__code">npm run eval:review -- export</code>），由整理脚本从理由里归纳，结果写回 patterns.json 后会出现在这里。</p>
        )}
      </section>

      <section className="evr-panel" aria-labelledby="evr-cov">
        <h2 id="evr-cov" className="evr-panel__title">任务族覆盖</h2>
        <div className="evr-table-wrap">
          <table className="evr-table">
            <thead><tr><th scope="col">任务族</th><th scope="col">轨迹</th><th scope="col">进批次</th><th scope="col">已复核</th><th scope="col">不通过</th></tr></thead>
            <tbody>
              {coverage.map(row => (
                <tr key={row.family}><th scope="row">{row.family}</th><td>{row.total}</td><td>{row.batched}</td><td>{row.reviewed}</td><td>{row.failed}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="evr-panel" aria-labelledby="evr-dims">
        <h2 id="evr-dims" className="evr-panel__title">按维度</h2>
        <ul className="evr-dims">
          {dims.map(row => (
            <li key={row.dim}><span>{DIMENSION_LABELS[row.dim]}</span><span className="evr-count">{row.reviewed} / {row.total} 已复核 · {row.failed} 不通过</span></li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export default EvalReviewWorkbench;
