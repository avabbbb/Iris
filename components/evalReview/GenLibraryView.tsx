// 评测工作台 → 生成：人工检查已经生成好的图片 / 视频（冻结的生成库，不在这里生成任何东西）。
// 每个产物一个二元结论（通过 / 不通过，看不出来就「无法判断」）+ 一句理由，和轨迹复核同一套结论条。
// 这些标注之后用来验证自动检查（按失败类型算 TPR / TNR）、比较修复与多抽几张（best-of-N），所以每条都带 group：同一个任务的不同版本。
// 2026-12-21：单个产物旁边列出脚本测量的检查（creative-checks.json，eval/creative/probe.mjs 写的，只在本地），
// 实测值直接写在条目后面；两两比较分「中立 / 按 Iris 风格」两种方式，理由可标「口味 / 手艺」（只有手艺会变成规则候选）。
import { ChevronLeft, ChevronRight, Download, FileUp } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EvalVerdict } from '../../types/evalTrace';
import type { GenAnnotation, GenCheckResult, GenComparison, GenComparisonChoice, GenComparisonMode, GenItem, GenItemChecks, GenLibraryInfo, GenReasonTag } from '../../types/evalGen';
import { GEN_ANNOTATION_SCHEMA, GEN_COMPARISON_SCHEMA, genComparisonMode, genGroups, genLibrarySummary, genPairs } from '../../eval/review/gen-shape.mjs';
import { COMPARISON_MODE_LABELS, HOUSE_RULES, HOUSE_RULES_VERSION, REASON_TAG_LABELS } from '../../eval/creative/house-rules.mjs';
import { isoTime } from '../../eval/review/shape.mjs';
import { createGenBrowserClient, detectGenLibraryClient, GEN_EXPORT_NAME, type GenLibraryClient } from './genLibraryApi';
import { VERDICT_LABELS, VerdictBar } from './VerdictBar';

const SOURCE_LABELS: Record<string, string> = {
  'aigc-seed': '项目导出',
  'iris-canvas-demo': 'Iris 画布',
  'user-upload': '用户上传',
  mock: '示例',
};
const KIND_LABELS = { image: '图片', video: '视频' } as const;

export function sourceLabel(source: string): string {
  return SOURCE_LABELS[source] ?? source;
}

function short(text: string, max = 90): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.isContentEditable));
}

function itemTitle(item: GenItem): string {
  return item.brief ? short(item.brief, 80) : '没有记录任务（只看画面本身）';
}

interface Draft { verdict: EvalVerdict | null; critique: string }

export function GenLibraryView({ initialClient, reviewer }: { initialClient?: GenLibraryClient; reviewer: string }) {
  const [client, setClient] = useState<GenLibraryClient | null>(initialClient ?? null);
  const [items, setItems] = useState<GenItem[]>([]);
  const [labels, setLabels] = useState<GenAnnotation[]>([]);
  const [info, setInfo] = useState<GenLibraryInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [source, setSource] = useState('all');
  const [kind, setKind] = useState<'all' | 'image' | 'video'>('all');
  const [onlyTodo, setOnlyTodo] = useState(false);
  const [mode, setMode] = useState<'single' | 'ab'>('single');
  const [abMode, setAbMode] = useState<GenComparisonMode>('neutral');
  const [comparisons, setComparisons] = useState<GenComparison[]>([]);
  const [checks, setChecks] = useState<Map<string, GenItemChecks>>(new Map());
  const drafts = useRef(new Map<string, Draft>());
  const anchor = useRef<HTMLSpanElement>(null);
  // Opening an item (or going back) starts at the workbench's top, not wherever the long list was scrolled to.
  const opened = useRef(false);
  useEffect(() => {
    if (!opened.current) { opened.current = true; return; }
    for (let node = anchor.current?.parentElement ?? null; node; node = node.parentElement) {
      const overflow = getComputedStyle(node).overflowY;
      if ((overflow === 'auto' || overflow === 'scroll') && node.scrollHeight > node.clientHeight) { node.scrollTop = 0; return; }
    }
    if (typeof window.scrollTo === 'function') try { window.scrollTo(0, 0); } catch { /* jsdom */ }
  }, [currentId]);

  const reload = useCallback(async (active: GenLibraryClient) => {
    setLoading(true);
    try {
      const [summary, list, notes, chosen, measured] = await Promise.all([active.info(), active.listItems(), active.listAnnotations(), active.listComparisons?.() ?? Promise.resolve([]), active.listChecks?.().catch(() => null) ?? Promise.resolve(null)]);
      setChecks(new Map((measured?.items ?? []).map(entry => [entry.itemId, entry])));
      setInfo(summary);
      setItems(list);
      setLabels(notes);
      setComparisons(chosen);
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
      const active = client ?? await detectGenLibraryClient();
      if (!alive) return;
      if (!client) setClient(active);
      await reload(active);
    })();
    return () => { alive = false; };
  }, [client, reload]);

  const mine = useMemo(() => new Map(labels.filter(row => row.reviewer === reviewer).map(row => [row.itemId, row])), [labels, reviewer]);
  const groups = useMemo(() => genGroups(items) as Map<string, string[]>, [items]);
  const sources = useMemo(() => [...new Set(items.map(item => item.source))].sort(), [items]);
  const pairs = useMemo(() => genPairs(items, { salt: reviewer }) as Array<{ id: string; group: string; a: string; b: string }>, [items, reviewer]);
  const compared = useMemo(() => new Map(comparisons.filter(row => row.reviewer === reviewer && genComparisonMode(row) === abMode).map(row => [row.pairId, row])), [comparisons, reviewer, abMode]);
  const canCompare = Boolean(client?.saveComparison) && pairs.length > 0;
  const rows = items.filter(item => (source === 'all' || item.source === source) && (kind === 'all' || item.kind === kind) && (!onlyTodo || !mine.has(item.id)));

  const importFiles = async (files: File[]) => {
    // A picked folder always reads in this browser, even next to a dev server whose library is empty.
    const target = client?.importFiles ? client : createGenBrowserClient();
    try {
      const result = await target.importFiles!(files);
      if (target !== client) setClient(target);
      else await reload(target);
      setError(result.missing.length ? `${result.missing.length} 个产物的文件不在所选文件夹里，会显示为占位` : '');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  };
  const exportJsonl = async () => {
    if (!client) return;
    const text = await client.exportAnnotations();
    const url = URL.createObjectURL(new Blob([text], { type: 'application/x-ndjson' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `gen-${GEN_EXPORT_NAME}`;
    link.click();
    URL.revokeObjectURL(url);
  };
  const save = async (annotation: GenAnnotation) => {
    if (!client) return null;
    const saved = await client.saveAnnotation(annotation);
    setLabels(list => [...list.filter(row => !(row.itemId === saved.itemId && row.reviewer === saved.reviewer)), saved]);
    return saved;
  };

  const saveComparison = async (comparison: GenComparison) => {
    if (!client?.saveComparison) return null;
    const saved = await client.saveComparison(comparison);
    setComparisons(list => [...list.filter(row => !(row.pairId === saved.pairId && row.reviewer === saved.reviewer && genComparisonMode(row) === genComparisonMode(saved))), saved]);
    return saved;
  };

  const index = currentId ? rows.findIndex(item => item.id === currentId) : -1;
  const step = (delta: number) => {
    if (!rows.length) return;
    setCurrentId(rows[(Math.max(index, 0) + delta + rows.length) % rows.length].id);
  };
  const current = currentId ? items.find(item => item.id === currentId) ?? null : null;

  if (loading && !items.length) return <p className="evr__muted">正在读取生成库…</p>;
  if (!items.length) return <GenEmpty client={client} info={info} error={error} onImport={importFiles} />;
  if (current && client) {
    return (
      <>
      <span ref={anchor} hidden />
      <GenReview
        key={current.id}
        client={client}
        item={current}
        siblings={(groups.get(current.group) ?? []).filter(id => id !== current.id).map(id => items.find(item => item.id === id)!).filter(Boolean)}
        position={index >= 0 ? `${index + 1} / ${rows.length}` : ''}
        reviewer={reviewer}
        existing={mine.get(current.id) ?? null}
        checks={checks.get(current.id) ?? null}
        draft={drafts.current.get(current.id) ?? null}
        onDraft={(id, draft) => { if (draft) drafts.current.set(id, draft); else drafts.current.delete(id); }}
        onSave={save}
        onPrev={() => step(-1)}
        onNext={() => step(1)}
        onOpen={setCurrentId}
        onBack={() => setCurrentId(null)}
      />
      </>
    );
  }

  const summary = genLibrarySummary(items);
  const done = items.filter(item => mine.has(item.id)).length;
  const modeField = canCompare ? (
    <label className="evr-field">
      <span>方式</span>
      <select value={mode} onChange={event => setMode(event.target.value as 'single' | 'ab')} data-testid="evr-gen-mode">
        <option value="single">逐个检查</option>
        <option value="ab">两两比较（匿名）</option>
      </select>
    </label>
  ) : null;
  if (mode === 'ab' && canCompare && client) {
    return (
      <div className="evr-queue" data-testid="evr-gen-ab-queue">
        <span ref={anchor} hidden />
        <div className="evr-toolbar">
          {modeField}
          <label className="evr-field">
            <span>判断标准</span>
            <select value={abMode} onChange={event => setAbMode(event.target.value as GenComparisonMode)} data-testid="evr-ab-mode">
              <option value="neutral">{COMPARISON_MODE_LABELS.neutral}</option>
              <option value="house">{COMPARISON_MODE_LABELS.house}</option>
            </select>
          </label>
          <span className="evr-toolbar__spacer" />
          <span className="evr-count" data-testid="evr-ab-count">{COMPARISON_MODE_LABELS[abMode]} · 已比较 {pairs.filter(pair => compared.has(pair.id)).length} / {pairs.length} 对</span>
        </div>
        <GenCompare key={abMode} client={client} items={items} pairs={pairs} compared={compared} reviewer={reviewer} mode={abMode} onSave={saveComparison} />
      </div>
    );
  }
  return (
    <div className="evr-queue" data-testid="evr-gen-queue">
      <span ref={anchor} hidden />
      <div className="evr-toolbar">
        {modeField}
        <label className="evr-field">
          <span>来源</span>
          <select value={source} onChange={event => setSource(event.target.value)} data-testid="evr-gen-source">
            <option value="all">全部</option>
            {sources.map(key => <option key={key} value={key}>{sourceLabel(key)}</option>)}
          </select>
        </label>
        <label className="evr-field">
          <span>类型</span>
          <select value={kind} onChange={event => setKind(event.target.value as 'all' | 'image' | 'video')} data-testid="evr-gen-kind">
            <option value="all">全部</option>
            <option value="image">图片</option>
            <option value="video">视频</option>
          </select>
        </label>
        <label className="evr-check">
          <input type="checkbox" checked={onlyTodo} onChange={event => setOnlyTodo(event.target.checked)} />
          <span>只看未检查</span>
        </label>
        <span className="evr-toolbar__spacer" />
        <span className="evr-count" data-testid="evr-gen-count">已检查 {done} / {items.length}</span>
        {client?.mode === 'browser' && <ImportButton onImport={importFiles} quiet />}
        <button type="button" className="evr__btn evr__btn--quiet" onClick={() => void exportJsonl()} data-tip={`导出 ${GEN_EXPORT_NAME}`} data-testid="evr-gen-export"><Download size={14} aria-hidden="true" />导出</button>
      </div>
      <p className="evr__muted evr-queue__note" data-testid="evr-gen-summary">
        生成库 · {info?.location || '本地'}：图片 {summary.byKind.image ?? 0} 个、视频 {summary.byKind.video ?? 0} 个；{summary.groupsWithVariants} 组有多个版本{summary.withoutBrief ? `；${summary.withoutBrief} 个没有记录任务` : ''}。只看已经生成好的东西，这里不会再生成。
      </p>
      {error && <p className="evr__error" role="alert">{error}</p>}
      <ol className="evr-list" data-testid="evr-gen-list">
        {rows.map(item => {
          const verdict = mine.get(item.id)?.verdict ?? 'todo';
          const variants = groups.get(item.group)?.length ?? 1;
          const failing = checks.get(item.id)?.results.filter(result => result.status === 'fail').length ?? 0;
          return (
            <li key={item.id}>
              <button type="button" className="evr-item evr-item--gen" data-verdict={verdict} onClick={() => setCurrentId(item.id)} data-testid="evr-gen-item">
                <span className="evr-item__dot" aria-hidden="true" />
                <Thumb client={client} item={item} />
                <span className="evr-item__text">
                  <span className="evr-item__title">{itemTitle(item)}</span>
                  <span className="evr-item__meta">{[item.model || '模型未记录', sourceLabel(item.source), item.id].join(' · ')}</span>
                </span>
                <span className="evr-item__tags">
                  <span className="evr-tag">{KIND_LABELS[item.kind]}</span>
                  {variants > 1 && <span className="evr-tag">同组 {variants} 个</span>}
                  {failing > 0 && <span className="evr-tag evr-tag--warn" data-testid="evr-gen-check-tag">{failing} 项检查没过</span>}
                  {item.source === 'mock' && <span className="evr-tag evr-tag--mock">示例</span>}
                </span>
                <span className="evr-item__verdict">{verdict === 'todo' ? '未检查' : VERDICT_LABELS[verdict]}</span>
              </button>
            </li>
          );
        })}
      </ol>
      {!rows.length && <p className="evr__muted">没有符合筛选条件的产物。</p>}
    </div>
  );
}

function ImportButton({ onImport, quiet = false }: { onImport: (files: File[]) => void; quiet?: boolean }) {
  const input = useRef<HTMLInputElement | null>(null);
  // Folder picking: non-standard attributes React does not pass through. Set in the ref callback (commit phase), so
  // they are there as soon as the input is, not one effect later.
  const attach = useCallback((node: HTMLInputElement | null) => {
    input.current = node;
    node?.setAttribute('webkitdirectory', '');
    node?.setAttribute('directory', '');
  }, []);
  return (
    <>
      <input
        ref={attach}
        type="file"
        multiple
        hidden
        data-testid="evr-gen-import-input"
        onChange={event => { const files = [...(event.target.files ?? [])]; if (files.length) onImport(files); event.target.value = ''; }}
      />
      <button type="button" className={quiet ? 'evr__btn evr__btn--quiet' : 'evr__btn'} onClick={() => input.current?.click()} data-testid="evr-gen-import">
        <FileUp size={14} aria-hidden="true" />导入生成库文件夹
      </button>
    </>
  );
}

function GenEmpty({ client, info, error, onImport }: { client: GenLibraryClient | null; info: GenLibraryInfo | null; error: string; onImport: (files: File[]) => void }) {
  return (
    <div className="evr__empty" data-testid="evr-gen-empty">
      <p><strong>还没有生成库。</strong></p>
      <p>生成库是一个本地文件夹：<code className="evr__code">manifest.jsonl</code>（每行一个已经生成的图片或视频：任务、提示词、参考图、模型、来源、同组的 group）加上它指向的媒体文件。它只放在你自己的电脑上，不进仓库。</p>
      {client?.mode === 'dev' && (
        <p>开发服务会读 <code className="evr__code">{info?.location || 'eval/review-data/gen-library'}</code>，也可以用 <code className="evr__code">IRIS_GEN_LIBRARY=文件夹 npm run dev</code> 指到别处。</p>
      )}
      {error && <p className="evr__error" role="alert">{error}</p>}
      <ImportButton onImport={onImport} />
    </div>
  );
}

function Thumb({ client, item }: { client: GenLibraryClient | null; item: GenItem }) {
  const url = item.placeholder ? null : client?.mediaUrl(item.media) ?? null;
  if (!url) return <span className="evr-gen-thumb evr-gen-thumb--empty" aria-hidden="true" />;
  return item.kind === 'video'
    ? <video className="evr-gen-thumb" src={`${url}#t=0.1`} preload="metadata" muted playsInline aria-hidden="true" tabIndex={-1} />
    : <img className="evr-gen-thumb" src={url} alt="" loading="lazy" />;
}

function GenMedia({ client, item, anonymous = false }: { client: GenLibraryClient; item: GenItem; anonymous?: boolean }) {
  const url = item.placeholder ? null : client.mediaUrl(item.media);
  if (!url) {
    return (
      <div className="evr-gen-stage__media evr-media--placeholder" role="img" aria-label="占位：没有媒体文件" data-testid="evr-gen-placeholder">
        {item.placeholder ? '示例：没有真实媒体，这里只是占位' : anonymous ? '找不到这个文件' : `找不到这个文件：${item.media}`}
      </div>
    );
  }
  return item.kind === 'video'
    ? <video className="evr-gen-stage__media" src={url} controls loop playsInline preload="metadata" data-testid="evr-gen-media" />
    : <img className="evr-gen-stage__media" src={url} alt={item.brief ? short(item.brief, 60) : '生成的图片'} data-testid="evr-gen-media" />;
}

function GenReview({ client, item, siblings, position, reviewer, existing, checks, draft, onDraft, onSave, onPrev, onNext, onOpen, onBack }: {
  client: GenLibraryClient;
  item: GenItem;
  siblings: GenItem[];
  position: string;
  reviewer: string;
  existing: GenAnnotation | null;
  checks: GenItemChecks | null;
  draft: Draft | null;
  onDraft: (id: string, draft: Draft | null) => void;
  onSave: (annotation: GenAnnotation) => Promise<GenAnnotation | null>;
  onPrev: () => void;
  onNext: () => void;
  onOpen: (id: string) => void;
  onBack: () => void;
}) {
  const [verdict, setVerdict] = useState<EvalVerdict | null>(draft?.verdict ?? existing?.verdict ?? null);
  const [critique, setCritique] = useState(draft?.critique ?? existing?.critique ?? '');
  const [status, setStatus] = useState('');
  useEffect(() => { onDraft(item.id, { verdict, critique }); }, [item.id, verdict, critique, onDraft]);

  const save = useCallback(async (andNext: boolean) => {
    if (!verdict) { setStatus('先选「通过 / 不通过 / 无法判断」'); return; }
    const saved = await onSave({ schema: GEN_ANNOTATION_SCHEMA, itemId: item.id, group: item.group, verdict, critique, reviewer, timestamp: isoTime() })
      .catch(failure => { setStatus(failure instanceof Error ? failure.message : String(failure)); return null; });
    if (!saved) return;
    onDraft(item.id, null);
    setStatus('已保存');
    if (andNext) onNext();
  }, [verdict, critique, item.id, item.group, reviewer, onSave, onDraft, onNext]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === 'p') setVerdict('pass');
      else if (key === 'f') setVerdict('fail');
      else if (key === 'u') setVerdict('unknown');
      else if (key === 'j' || event.key === 'ArrowRight') onNext();
      else if (key === 'k' || event.key === 'ArrowLeft') onPrev();
      else if (event.key === 'Escape') onBack();
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onNext, onPrev, onBack]);

  const size = [item.width && item.height ? `${item.width}×${item.height}` : null, item.durationSec ? `${item.durationSec} 秒` : null].filter(Boolean).join(' · ');
  const references = item.references ?? [];
  return (
    <div className="evr-trace" data-testid="evr-gen-review">
      <header className="evr-facts" data-testid="evr-gen-facts">
        <div className="evr-facts__top">
          <div className="evr-facts__task">
            <h2 className="evr-facts__title">{itemTitle(item)}</h2>
            <p className="evr-facts__meta">
              <span className="evr-tag">{KIND_LABELS[item.kind]}</span>
              {item.family && <span className="evr-tag">{item.family}</span>}
              <span className={item.source === 'mock' ? 'evr-tag evr-tag--mock' : 'evr-tag'}>{sourceLabel(item.source)}</span>
              {(item.attempt ?? 1) > 1 && <span className="evr-tag">第 {item.attempt} 版</span>}
            </p>
          </div>
          <div className="evr-facts__nav">
            <button type="button" className="evr__btn evr__btn--quiet evr-gen__back" onClick={onBack} data-testid="evr-gen-back">返回列表</button>
            <button type="button" className="evr__icon" onClick={onPrev} aria-label="上一个（K）" data-tip="上一个（K）"><ChevronLeft size={16} aria-hidden="true" /></button>
            <span className="evr-count">{position}</span>
            <button type="button" className="evr__icon" onClick={onNext} aria-label="下一个（J）" data-tip="下一个（J）"><ChevronRight size={16} aria-hidden="true" /></button>
          </div>
        </div>
        <dl className="evr-facts__grid">
          <div><dt>模型</dt><dd>{item.model || '没有记录'}{item.provider ? ` · ${item.provider}` : ''}</dd></div>
          <div><dt>来源</dt><dd>{sourceLabel(item.source)} · {item.id}</dd></div>
          <div><dt>同组</dt><dd>{siblings.length ? `还有 ${siblings.length} 个版本（${item.group}）` : `只有这一个（${item.group}）`}</dd></div>
          <div><dt>规格</dt><dd>{size || '没有记录'}{typeof item.costYuan === 'number' ? ` · ¥${item.costYuan}` : ''}</dd></div>
        </dl>
      </header>
      <div className="evr-gen__grid">
        <figure className="evr-gen-stage" data-testid="evr-gen-stage">
          <GenMedia client={client} item={item} />
        </figure>
        <aside className="evr-gen__side" aria-label="任务和参考">
          <section className="evr-gen__block">
            <h3 className="evr-margin__title">任务</h3>
            <p className="evr-gen__brief" data-testid="evr-gen-brief">{item.brief || '没有记录当时的任务，只能看画面本身有没有瑕疵。'}</p>
          </section>
          {checks && <GenChecks checks={checks} />}
          {item.prompt && (
            <section className="evr-gen__block">
              <h3 className="evr-margin__title">提示词</h3>
              <pre className="evr-step__card evr-gen__prompt">{item.prompt}</pre>
              {item.promptNote && <p className="evr__muted">{item.promptNote}</p>}
            </section>
          )}
          {!item.prompt && item.promptNote && <p className="evr__muted">{item.promptNote}</p>}
          {references.length > 0 && (
            <section className="evr-gen__block" data-testid="evr-gen-refs">
              <h3 className="evr-margin__title">参考</h3>
              <ul className="evr-gen__refs">
                {references.map((ref, at) => {
                  const url = ref.path ? client.mediaUrl(ref.path) : null;
                  return (
                    <li key={`${ref.path ?? 'missing'}-${at}`} className="evr-gen__ref">
                      {url ? <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={ref.note || ref.role || '参考图'} loading="lazy" /></a> : <span className="evr-gen-thumb evr-gen-thumb--empty" aria-hidden="true" />}
                      <span className="evr-gen__ref-text">{[ref.role, ref.note].filter(Boolean).join(' · ') || ref.path}{!url && ref.path === null ? '（没有保留文件）' : ''}</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {siblings.length > 0 && (
            <section className="evr-gen__block" data-testid="evr-gen-siblings">
              <h3 className="evr-margin__title">同组其他版本</h3>
              <ul className="evr-gen__refs">
                {siblings.map(entry => (
                  <li key={entry.id}>
                    <button type="button" className="evr-gen__ref evr-gen__sibling" onClick={() => onOpen(entry.id)}>
                      <Thumb client={client} item={entry} />
                      <span className="evr-gen__ref-text">{entry.id}{(entry.attempt ?? 1) > 1 ? ` · 第 ${entry.attempt} 版` : ''}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
      <VerdictBar
        verdict={verdict}
        onVerdict={setVerdict}
        critique={critique}
        onCritique={setCritique}
        onSave={andNext => void save(andNext)}
        status={status}
        placeholder="理由：对照任务，哪里对、哪里不对（手、脸、文字、构图、和参考图不一致……）。写具体的，后面会据此归纳失败类型。"
      />
    </div>
  );
}

const CHOICES: Array<{ id: GenComparisonChoice; label: string; key: string }> = [
  { id: 'a', label: 'A 更好', key: 'A' },
  { id: 'b', label: 'B 更好', key: 'B' },
  { id: 'same', label: '差不多', key: 'S' },
  { id: 'neither', label: '都不能用', key: 'N' },
];

/**
 * Anonymous A/B: the brief and references are shown (they are the task), the two outputs only as 「A」 / 「B」.
 * Model, version, id and source are hidden until this pair has a saved choice, then shown under each side.
 */
function GenCompare({ client, items, pairs, compared, reviewer, mode, onSave }: {
  client: GenLibraryClient;
  items: GenItem[];
  pairs: Array<{ id: string; group: string; a: string; b: string }>;
  compared: Map<string, GenComparison>;
  reviewer: string;
  mode: GenComparisonMode;
  onSave: (comparison: GenComparison) => Promise<GenComparison | null>;
}) {
  const byId = useMemo(() => new Map(items.map(item => [item.id, item])), [items]);
  const firstOpen = Math.max(pairs.findIndex(pair => !compared.has(pair.id)), 0);
  const [at, setAt] = useState(firstOpen);
  const pair = pairs[Math.min(at, pairs.length - 1)];
  const saved = pair ? compared.get(pair.id) ?? null : null;
  const [choice, setChoice] = useState<GenComparisonChoice | null>(saved?.choice ?? null);
  const [reason, setReason] = useState(saved?.reason ?? '');
  const [reasonTag, setReasonTag] = useState<GenReasonTag | null>(saved?.reasonTag ?? null);
  const [status, setStatus] = useState('');
  const [shownFor, setShownFor] = useState(pair?.id);
  if (pair && shownFor !== pair.id) {
    setShownFor(pair.id);
    setChoice(saved?.choice ?? null);
    setReason(saved?.reason ?? '');
    setReasonTag(saved?.reasonTag ?? null);
    setStatus('');
  }
  const go = useCallback((delta: number) => setAt(value => (value + delta + pairs.length) % pairs.length), [pairs.length]);
  const save = useCallback(async (andNext: boolean) => {
    if (!pair) return;
    if (!choice) { setStatus('先选「A 更好 / B 更好 / 差不多 / 都不能用」'); return; }
    const row = await onSave({ schema: GEN_COMPARISON_SCHEMA, pairId: pair.id, group: pair.group, a: pair.a, b: pair.b, choice, reason, mode, reasonTag: reason.trim() ? reasonTag : null, reviewer, timestamp: isoTime() })
      .catch(failure => { setStatus(failure instanceof Error ? failure.message : String(failure)); return null; });
    if (!row) return;
    setStatus('已保存');
    if (andNext) go(1);
  }, [pair, choice, reason, reasonTag, mode, reviewer, onSave, go]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
      const key = event.key.toLowerCase();
      const hit = CHOICES.find(entry => entry.key.toLowerCase() === key);
      if (hit) setChoice(hit.id);
      else if (key === 'j' || event.key === 'ArrowRight') go(1);
      else if (key === 'k' || event.key === 'ArrowLeft') go(-1);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go]);

  if (!pair) return <p className="evr__muted">没有可以比较的同组版本。</p>;
  const sideA = byId.get(pair.a);
  const sideB = byId.get(pair.b);
  if (!sideA || !sideB) return <p className="evr__muted">这一对里有产物不在生成库里了。</p>;
  const references = sideA.references ?? [];
  const reveal = (item: GenItem) => [item.model || '模型未记录', (item.attempt ?? 1) > 1 ? `第 ${item.attempt} 版` : null, item.id].filter(Boolean).join(' · ');
  return (
    <div className="evr-trace evr-ab" data-testid="evr-gen-ab">
      <header className="evr-facts">
        <div className="evr-facts__top">
          <div className="evr-facts__task">
            <h2 className="evr-facts__title" data-testid="evr-ab-brief">{sideA.brief || '没有记录任务：只比画面本身'}</h2>
            <p className="evr-facts__meta">
              <span className="evr-tag">{KIND_LABELS[sideA.kind]}</span>
              {sideA.family && <span className="evr-tag">{sideA.family}</span>}
              <span className="evr-tag">匿名 · 左右随机</span>
              <span className="evr-tag" data-testid="evr-ab-mode-tag">{COMPARISON_MODE_LABELS[mode]}</span>
            </p>
          </div>
          <div className="evr-facts__nav">
            <button type="button" className="evr__icon" onClick={() => go(-1)} aria-label="上一对（K）" data-tip="上一对（K）"><ChevronLeft size={16} aria-hidden="true" /></button>
            <span className="evr-count">{Math.min(at, pairs.length - 1) + 1} / {pairs.length}</span>
            <button type="button" className="evr__icon" onClick={() => go(1)} aria-label="下一对（J）" data-tip="下一对（J）"><ChevronRight size={16} aria-hidden="true" /></button>
          </div>
        </div>
        {references.length > 0 && <p className="evr__muted">参考：{references.map(ref => [ref.role, ref.note].filter(Boolean).join(' · ') || ref.path || '没有保留文件').join('；')}</p>}
        {mode === 'house' && (
          <details className="evr-ab__rules" open data-testid="evr-ab-house-rules">
            <summary>Iris 风格规则 {HOUSE_RULES_VERSION}：按这些规则比较；用户给的品牌和参考优先</summary>
            <ol>
              {HOUSE_RULES.map(rule => <li key={rule.id}><span className="evr-ab__rule-id">{rule.id}</span>{rule.text}</li>)}
            </ol>
          </details>
        )}
      </header>
      <div className="evr-ab__pair">
        {([['A', sideA], ['B', sideB]] as Array<[string, GenItem]>).map(([label, item]) => (
          <figure key={label} className="evr-ab__side" data-testid={`evr-ab-side-${label.toLowerCase()}`}>
            <figcaption className="evr-ab__label">{label}{saved ? <span className="evr__muted"> · {reveal(item)}</span> : null}</figcaption>
            <div className="evr-gen-stage"><GenMedia client={client} item={item} anonymous /></div>
          </figure>
        ))}
      </div>
      <div className="evr-verdict" data-testid="evr-ab-verdict">
        <div className="evr-verdict__buttons" role="radiogroup" aria-label="哪个更好">
          {CHOICES.map(entry => (
            <button key={entry.id} type="button" role="radio" aria-checked={choice === entry.id} className="evr-verdict__btn" data-verdict={entry.id === 'neither' ? 'fail' : entry.id === 'same' ? 'unknown' : 'pass'} data-testid={`evr-ab-${entry.id}`} onClick={() => setChoice(entry.id)}>
              {entry.label}<kbd>{entry.key}</kbd>
            </button>
          ))}
        </div>
        <label className="evr-verdict__critique">
          <span className="conn-sr">理由（可选）</span>
          <textarea value={reason} onChange={event => setReason(event.target.value)} placeholder="理由（可选）：哪里更好，或者为什么都不能用。" rows={2} data-testid="evr-ab-reason" />
        </label>
        <div className="evr-ab__tags" role="group" aria-label="理由是口味还是手艺">
          {(['taste', 'craft'] as GenReasonTag[]).map(tag => (
            <button
              key={tag}
              type="button"
              aria-pressed={reasonTag === tag}
              className="evr-ab__tag"
              disabled={!reason.trim()}
              onClick={() => setReasonTag(value => (value === tag ? null : tag))}
              data-tip={tag === 'taste' ? '口味：见仁见智的偏好，只记录分歧，不改规则' : '手艺：谁都能指出来的毛病，会成为规则候选'}
              data-testid={`evr-ab-tag-${tag}`}
            >
              {REASON_TAG_LABELS[tag]}
            </button>
          ))}
        </div>
        <div className="evr-verdict__actions">
          <button type="button" className="evr__btn evr__btn--quiet" onClick={() => void save(false)}>保存</button>
          <button type="button" className="evr__btn evr__btn--primary" onClick={() => void save(true)} data-testid="evr-ab-save-next">保存并下一对</button>
        </div>
        {status && <p className="evr-verdict__status" role="status">{status}</p>}
      </div>
    </div>
  );
}

const CHECK_STATUS_LABELS: Record<GenCheckResult['status'], string> = { pass: '通过', fail: '不通过', unknown: '无法判断', 'n/a': '不适用' };

/**
 * Measured checks for one item: status, the expectation, and the measured value inline. No scores. 不适用 rows
 * (delivery-format conventions on an intermediate such as an asset sheet) count neither way: the heading is
 * passed / applicable.
 */
function GenChecks({ checks }: { checks: GenItemChecks }) {
  const passed = checks.results.filter(result => result.status === 'pass').length;
  const notApplicable = checks.results.filter(result => result.status === 'n/a').length;
  return (
    <section className="evr-gen__block" data-testid="evr-gen-checks">
      <h3 className="evr-margin__title">检查 · 脚本测量 {passed} / {checks.results.length - notApplicable} 通过{notApplicable > 0 ? ` · ${notApplicable} 项不适用` : ''}</h3>
      <ul className="evr-gen__checks">
        {checks.results.map(result => (
          <li key={result.id} className="evr-gen__check" data-status={result.status} data-testid="evr-gen-check">
            <span className="evr-gen__check-dot" aria-hidden="true" />
            <span className="evr-gen__check-text">
              <span className="conn-sr">{CHECK_STATUS_LABELS[result.status]}：</span>{result.text}
              {result.origin === 'iris-convention' && <span className="evr-gen__check-origin"> · 惯例</span>}
              {result.status === 'n/a'
                ? <span className="evr-gen__check-value"> · 不适用{result.note ? `：${result.note}` : ''}，{result.expected}</span>
                : <span className="evr-gen__check-value"> · 实测 {result.measured ?? '—'}{result.status !== 'pass' ? `，要求 ${result.expected}` : ''}</span>}
            </span>
          </li>
        ))}
      </ul>
      <p className="evr__muted evr-gen__check-note">{checks.verifier.id} {checks.verifier.version} · 只测文件本身，画面好不好还要人看</p>
    </section>
  );
}

export default GenLibraryView;
