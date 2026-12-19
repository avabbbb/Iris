// Data for the eval review workbench. Two sources, same shape:
//   dev      `npm run dev`: the dev-server API (server/viteEvalReviewPlugin.ts) over the review store
//            (local JSONL, optionally mirrored to Langfuse).
//   browser  anywhere else (hosted page, desktop shell): the reviewer imports a traces.jsonl file; labels
//            stay in this browser (localStorage) and leave as an annotations.jsonl download.
import { annotationError, annotationExportRow, summarizeTrace } from '../../eval/review/shape.mjs';
import { sampleBatch } from '../../eval/review/sampling.mjs';
import type {
  EvalAnnotation,
  EvalFailureMode,
  EvalReviewBatch,
  EvalReviewStoreInfo,
  EvalTrace,
  EvalTraceSummary,
} from '../../types/evalTrace';
import type { EvalAnalysisData } from '../../types/evalAnalysis';

export const EVAL_API = '/__iris_eval/';

export interface EvalReviewClient {
  mode: 'dev' | 'browser';
  info(): Promise<(EvalReviewStoreInfo & { lastSync?: { ok: boolean; error: string | null } | null }) | null>;
  listTraces(): Promise<EvalTraceSummary[]>;
  getTrace(id: string): Promise<EvalTrace | null>;
  listAnnotations(): Promise<EvalAnnotation[]>;
  saveAnnotation(annotation: EvalAnnotation): Promise<EvalAnnotation & { syncError?: string }>;
  listBatches(): Promise<EvalReviewBatch[]>;
  createBatch(size?: number): Promise<EvalReviewBatch>;
  readPatterns(): Promise<EvalFailureMode[] | null>;
  exportAnnotations(): Promise<string>;
  /** Offline analysis files (coverage, mutation, failures, experiments); null when there is no dev server. */
  readAnalysis?(): Promise<EvalAnalysisData | null>;
  /** Browser mode only: load traces from a traces.jsonl file. */
  importTraces?(text: string): number;
}

async function json<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body?.ok === false) throw new Error(body?.error || `HTTP ${response.status}`);
  return body as T;
}

export function createDevClient(fetchImpl: typeof fetch = (input, init) => fetch(input, init)): EvalReviewClient {
  const get = <T>(path: string) => fetchImpl(EVAL_API + path, { headers: { accept: 'application/json' } }).then(json<T>);
  const post = <T>(path: string, body: unknown) => fetchImpl(EVAL_API + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(json<T>);
  return {
    mode: 'dev',
    info: async () => {
      const body = await get<{ store: EvalReviewStoreInfo; lastSync: { ok: boolean; error: string | null } | null }>('info');
      return { ...body.store, lastSync: body.lastSync };
    },
    listTraces: async () => (await get<{ traces: EvalTraceSummary[] }>('traces')).traces,
    getTrace: async id => (await get<{ trace: EvalTrace }>(`traces/${encodeURIComponent(id)}`)).trace,
    listAnnotations: async () => (await get<{ annotations: EvalAnnotation[] }>('annotations')).annotations,
    saveAnnotation: async annotation => (await post<{ annotation: EvalAnnotation & { syncError?: string } }>('annotations', annotation)).annotation,
    listBatches: async () => (await get<{ batches: EvalReviewBatch[] }>('batches')).batches,
    createBatch: async (size = 20) => (await post<{ batch: EvalReviewBatch }>('batches', { size })).batch,
    readPatterns: async () => (await get<{ patterns: EvalFailureMode[] | null }>('patterns')).patterns,
    readAnalysis: async () => (await get<{ analysis: EvalAnalysisData }>('analysis')).analysis,
    exportAnnotations: async () => {
      const response = await fetchImpl(EVAL_API + 'export/annotations.jsonl');
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.text();
    },
  };
}

const LS_ANNOTATIONS = 'iris.evalReview.annotations.v1';
const LS_BATCHES = 'iris.evalReview.batches.v1';

function readLs<T>(key: string, fallback: T): T {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) as T : fallback; } catch { return fallback; }
}
function writeLs(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* quota: the export button still works */ }
}

export function parseTracesJsonl(text: string): EvalTrace[] {
  const out: EvalTrace[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line) as EvalTrace;
      if (row?.schema === 'iris.eval-trace/1' && row.id && row.task) out.push(row);
    } catch { /* skip a bad line */ }
  }
  return out;
}

export function createBrowserClient(): EvalReviewClient {
  const traces = new Map<string, EvalTrace>();
  return {
    mode: 'browser',
    info: async () => ({ kind: 'local', location: '本浏览器', langfuse: { configured: false, host: null } }),
    importTraces(text: string) {
      const rows = parseTracesJsonl(text);
      for (const row of rows) traces.set(row.id, row);
      return rows.length;
    },
    listTraces: async () => [...traces.values()].map(trace => summarizeTrace(trace) as EvalTraceSummary),
    getTrace: async id => traces.get(id) ?? null,
    listAnnotations: async () => readLs<EvalAnnotation[]>(LS_ANNOTATIONS, []),
    saveAnnotation: async annotation => {
      const problem = annotationError(annotation);
      if (problem) throw new Error(problem);
      const rows = readLs<EvalAnnotation[]>(LS_ANNOTATIONS, []).filter(row => !(row.traceId === annotation.traceId && row.reviewer === annotation.reviewer));
      rows.push(annotation);
      writeLs(LS_ANNOTATIONS, rows);
      return annotation;
    },
    listBatches: async () => readLs<EvalReviewBatch[]>(LS_BATCHES, []),
    createBatch: async (size = 20) => {
      const batches = readLs<EvalReviewBatch[]>(LS_BATCHES, []);
      const done = new Set(batches.flatMap(batch => batch.traceIds));
      const summaries = [...traces.values()].map(trace => summarizeTrace(trace) as EvalTraceSummary);
      const batch = sampleBatch(summaries, { size, exclude: done }) as EvalReviewBatch;
      if (!batch.traceIds.length) throw new Error('没有还没进批次的轨迹了');
      writeLs(LS_BATCHES, [...batches, batch]);
      return batch;
    },
    readPatterns: async () => null,
    readAnalysis: async () => null,
    exportAnnotations: async () => readLs<EvalAnnotation[]>(LS_ANNOTATIONS, []).map(row => JSON.stringify(annotationExportRow(row))).join('\n'),
  };
}

/** Dev API when the dev server answers; otherwise the in-browser client. */
export async function detectEvalReviewClient(fetchImpl: typeof fetch = (input, init) => fetch(input, init)): Promise<EvalReviewClient> {
  try {
    const response = await fetchImpl(EVAL_API + 'info', { headers: { accept: 'application/json' } });
    const type = response.headers.get('content-type') || '';
    if (response.ok && type.includes('json')) return createDevClient(fetchImpl);
  } catch { /* no dev server */ }
  return createBrowserClient();
}
