// Data for the workbench's 生成 queue: a frozen library of existing generated images / videos (no generation here).
//   dev      `npm run dev`: server/genLibraryMiddleware.ts over eval/review-data/gen-library/ (or IRIS_GEN_LIBRARY);
//            labels are appended to labels.jsonl next to the manifest.
//   browser  anywhere else: the reviewer picks the library folder (manifest.jsonl + media/ + refs/); files stay in this
//            browser as object URLs, labels in localStorage, and leave as an annotations.export.jsonl download.
import { GEN_ANNOTATION_SCHEMA, GEN_COMPARISON_SCHEMA, genAnnotationError, genComparisonError, genComparisonMode, genExportJsonl, latestGenAnnotations, latestGenComparisons, parseGenManifest, safeLibraryPath } from '../../eval/review/gen-shape.mjs';
import type { GenAnnotation, GenChecksDocument, GenComparison, GenItem, GenLibraryInfo } from '../../types/evalGen';

export const GEN_API = '/__iris_eval/gen/';
export const GEN_EXPORT_NAME = 'annotations.export.jsonl';
export const GEN_CHECKS_NAME = 'creative-checks.json';
const LS_GEN_LABELS = 'iris.evalReview.gen.labels.v1';
const LS_GEN_COMPARISONS = 'iris.evalReview.gen.comparisons.v1';

export interface GenImportResult { items: number; problems: number; missing: string[] }

export interface GenLibraryClient {
  mode: 'dev' | 'browser';
  info(): Promise<GenLibraryInfo>;
  listItems(): Promise<GenItem[]>;
  /** A URL the page can show for a library path, or null when the file is not available. */
  mediaUrl(path: string | null | undefined): string | null;
  listAnnotations(): Promise<GenAnnotation[]>;
  saveAnnotation(annotation: GenAnnotation): Promise<GenAnnotation>;
  exportAnnotations(): Promise<string>;
  /** Anonymous A/B choices (newest per pair + reviewer). Optional: a client without them hides 两两比较. */
  listComparisons?(): Promise<GenComparison[]>;
  saveComparison?(comparison: GenComparison): Promise<GenComparison>;
  /** Measured checks per item (creative-checks.json written by eval/creative/probe.mjs), or null when not probed. */
  listChecks?(): Promise<GenChecksDocument | null>;
  /** Browser mode: load a picked library folder (or loose files including manifest.jsonl). */
  importFiles?(files: File[]): Promise<GenImportResult>;
}

async function json<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body?.ok === false) throw new Error(body?.error || `HTTP ${response.status}`);
  return body as T;
}

export function createGenDevClient(fetchImpl: typeof fetch = (input, init) => fetch(input, init)): GenLibraryClient {
  const get = <T>(path: string) => fetchImpl(GEN_API + path, { headers: { accept: 'application/json' } }).then(json<T>);
  return {
    mode: 'dev',
    info: async () => (await get<{ library: GenLibraryInfo }>('info')).library,
    listItems: async () => (await get<{ items: GenItem[] }>('items')).items,
    mediaUrl: path => {
      const clean = safeLibraryPath(path ?? '');
      return clean ? `${GEN_API}media/${clean.split('/').map(encodeURIComponent).join('/')}` : null;
    },
    listAnnotations: async () => (await get<{ annotations: GenAnnotation[] }>('annotations')).annotations,
    saveAnnotation: async annotation => (await fetchImpl(GEN_API + 'annotations', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(annotation),
    }).then(json<{ annotation: GenAnnotation }>)).annotation,
    listComparisons: async () => (await get<{ comparisons: GenComparison[] }>('comparisons')).comparisons,
    listChecks: async () => (await get<{ checks: GenChecksDocument | null }>('checks').catch(() => ({ checks: null }))).checks,
    saveComparison: async comparison => (await fetchImpl(GEN_API + 'comparisons', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(comparison),
    }).then(json<{ comparison: GenComparison }>)).comparison,
    exportAnnotations: async () => {
      const response = await fetchImpl(GEN_API + 'export/' + GEN_EXPORT_NAME);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.text();
    },
  };
}

function readLabels(): GenAnnotation[] {
  try { const raw = localStorage.getItem(LS_GEN_LABELS); return raw ? JSON.parse(raw) as GenAnnotation[] : []; } catch { return []; }
}
function writeLabels(rows: GenAnnotation[]) {
  try { localStorage.setItem(LS_GEN_LABELS, JSON.stringify(rows)); } catch { /* quota: export still works */ }
}

function readComparisons(): GenComparison[] {
  try { const raw = localStorage.getItem(LS_GEN_COMPARISONS); return raw ? JSON.parse(raw) as GenComparison[] : []; } catch { return []; }
}
function writeComparisons(rows: GenComparison[]) {
  try { localStorage.setItem(LS_GEN_COMPARISONS, JSON.stringify(rows)); } catch { /* quota */ }
}

function readText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result ?? ''));
    reader.onerror = () => fail(reader.error ?? new Error('read failed'));
    reader.readAsText(file);
  });
}

/** The path of a picked file relative to the folder that holds manifest.jsonl. */
function relativeTo(file: File, base: string): string | null {
  const full = ((file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name).replace(/\\/g, '/');
  if (!base) return full;
  return full.startsWith(base) ? full.slice(base.length) : null;
}

export function createGenBrowserClient(urlFactory: (file: File) => string = file => URL.createObjectURL(file)): GenLibraryClient {
  let items: GenItem[] = [];
  let checks: GenChecksDocument | null = null;
  let label = '';
  const files = new Map<string, File>();
  const urls = new Map<string, string>();
  return {
    mode: 'browser',
    info: async () => ({ location: label || '本浏览器', items: items.length, configured: items.length > 0 }),
    listItems: async () => items,
    mediaUrl: path => {
      const clean = safeLibraryPath(path ?? '');
      const file = clean ? files.get(clean) : undefined;
      if (!clean || !file) return null;
      if (!urls.has(clean)) urls.set(clean, urlFactory(file));
      return urls.get(clean)!;
    },
    async importFiles(picked: File[]) {
      const manifest = picked.find(file => (file.name || '').toLowerCase() === 'manifest.jsonl');
      if (!manifest) throw new Error('没找到 manifest.jsonl：请选择生成库所在的文件夹');
      const full = ((manifest as File & { webkitRelativePath?: string }).webkitRelativePath || manifest.name).replace(/\\/g, '/');
      const base = full.slice(0, full.length - manifest.name.length);
      const parsed = parseGenManifest(await readText(manifest));
      files.clear();
      urls.clear();
      for (const file of picked) {
        const relative = relativeTo(file, base);
        const clean = relative ? safeLibraryPath(relative) : null;
        if (clean) files.set(clean, file);
      }
      items = parsed.items as GenItem[];
      const checksFile = picked.find(file => (file.name || '').toLowerCase() === GEN_CHECKS_NAME && relativeTo(file, base) === GEN_CHECKS_NAME);
      checks = null;
      if (checksFile) {
        try {
          const doc = JSON.parse(await readText(checksFile));
          if (doc?.schema === 'iris.creative-checks/1' && Array.isArray(doc.items)) checks = doc as GenChecksDocument;
        } catch { /* a broken checks file only hides the checklist */ }
      }
      label = base.replace(/\/$/, '').split('/').pop() || '本浏览器';
      const missing = items.filter(item => !item.placeholder && !files.has(item.media)).map(item => item.id);
      return { items: items.length, problems: parsed.problems.length, missing };
    },
    listAnnotations: async () => latestGenAnnotations(readLabels()) as GenAnnotation[],
    saveAnnotation: async annotation => {
      const row = { ...annotation, schema: GEN_ANNOTATION_SCHEMA } as GenAnnotation;
      const problem = genAnnotationError(row);
      if (problem) throw new Error(problem);
      writeLabels([...readLabels().filter(entry => !(entry.itemId === row.itemId && entry.reviewer === row.reviewer)), row]);
      return row;
    },
    listComparisons: async () => latestGenComparisons(readComparisons()) as GenComparison[],
    listChecks: async () => checks,
    saveComparison: async comparison => {
      const row = { ...comparison, schema: GEN_COMPARISON_SCHEMA } as GenComparison;
      const problem = genComparisonError(row);
      if (problem) throw new Error(problem);
      writeComparisons([...readComparisons().filter(entry => !(entry.pairId === row.pairId && entry.reviewer === row.reviewer && genComparisonMode(entry) === genComparisonMode(row))), row]);
      return row;
    },
    exportAnnotations: async () => genExportJsonl(latestGenAnnotations(readLabels()), items),
  };
}

/** Dev API when the dev server answers; otherwise the in-browser client. */
export async function detectGenLibraryClient(fetchImpl: typeof fetch = (input, init) => fetch(input, init)): Promise<GenLibraryClient> {
  try {
    const response = await fetchImpl(GEN_API + 'info', { headers: { accept: 'application/json' } });
    const type = response.headers.get('content-type') || '';
    if (response.ok && type.includes('json')) return createGenDevClient(fetchImpl);
  } catch { /* no dev server */ }
  return createGenBrowserClient();
}
