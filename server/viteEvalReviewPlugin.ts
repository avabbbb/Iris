/**
 * Dev-server API behind the eval review workbench (连接 → 评测). `npm run dev` only (apply: 'serve'):
 * it reads and writes the local review store (eval/review-data/, gitignored) or mirrors to Langfuse
 * when IRIS_EVAL_STORE=langfuse. Never part of a production build, so the hosted page has no access
 * to anyone's traces; there the workbench falls back to importing a traces.jsonl file in the browser.
 *
 *   GET  /__iris_eval/info                    store kind, location, Langfuse configured (no secrets)
 *   GET  /__iris_eval/traces                  trace summaries
 *   GET  /__iris_eval/traces/:id              one full trace
 *   GET  /__iris_eval/annotations             newest label per (trace, reviewer)
 *   POST /__iris_eval/annotations             save one label (Pass / Fail / 无法判断 + critique + span notes)
 *   GET  /__iris_eval/batches                 review batches
 *   POST /__iris_eval/batches                 sample the next batch ({ size?, seed? })
 *   GET  /__iris_eval/patterns                failure modes from the offline taxonomy script, or null
 *   GET  /__iris_eval/export/annotations.jsonl  flat export for that script
 *   GET  /__iris_eval/analysis                coverage / mutation / failures / experiment plan + report JSON written
 *                                             offline into eval/review-data/ (each null until its script ran)
 *   /__iris_eval/gen/*                        the 生成 queue's frozen generation library (server/genLibraryMiddleware.ts)
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Connect, Plugin } from 'vite';
import { createReviewStore } from '../eval/review/store.mjs';
import { sampleBatch } from '../eval/review/sampling.mjs';
import { annotationExportRow } from '../eval/review/trace.mjs';
import { displayStoreLocation } from '../eval/review/shape.mjs';
import { createGenLibraryStore } from '../eval/review/gen-store.mjs';
import { createGenLibraryMiddleware, type GenLibraryBackend } from './genLibraryMiddleware';
import type { EvalAnnotation, EvalReviewBatch, EvalReviewStore, EvalTraceSummary } from '../types/evalTrace';

export const EVAL_REVIEW_PREFIX = '/__iris_eval/';
const MAX_BODY = 1_000_000;

function send(res: ServerResponse, status: number, body: unknown, type = 'application/json; charset=utf-8') {
  res.statusCode = status;
  res.setHeader('content-type', type);
  res.setHeader('cache-control', 'no-store');
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw Object.assign(new Error('body too large'), { status: 413 });
    chunks.push(chunk as Buffer);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
}

/** The offline analysis files the 「分析」 / 「实验」 tabs read; a missing or unreadable file is null. */
export function readAnalysisFiles(dataDir: string) {
  const read = (name: string) => {
    const file = join(dataDir, name);
    if (!existsSync(file)) return null;
    try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
  };
  return {
    coverage: read('coverage.json'),
    mutation: read('mutation.json'),
    failures: read('failures.json'),
    experimentPlan: read('experiment-plan.json'),
    experimentReport: read('experiment-report.json'),
  };
}

/** POSTs must come from this dev server's own page (no cross-site writes into the store). */
function sameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}

export function createEvalReviewMiddleware(getStore: () => EvalReviewStore & { lastSync?: unknown }, root: string = process.cwd()): Connect.NextHandleFunction {
  return (req, res, next) => {
    const raw = (req as IncomingMessage & { originalUrl?: string }).originalUrl ?? req.url ?? '';
    if (!raw.startsWith(EVAL_REVIEW_PREFIX)) return next();
    const path = raw.slice(EVAL_REVIEW_PREFIX.length).split('?')[0];
    const method = (req.method || 'GET').toUpperCase();
    void (async () => {
      try {
        const store = getStore();
        if (method === 'POST' && !sameOrigin(req)) return send(res, 403, { ok: false, error: 'cross-origin write refused' });
        // The page never sees an absolute local path: location is relative to the project root (or a host origin).
        if (method === 'GET' && path === 'info') return send(res, 200, { ok: true, store: publicStoreInfo(store.info(), root), lastSync: store.lastSync ?? null });
        if (method === 'GET' && path === 'traces') return send(res, 200, { ok: true, traces: await store.listTraces() });
        if (method === 'GET' && path.startsWith('traces/')) {
          const trace = await store.getTrace(decodeURIComponent(path.slice('traces/'.length)));
          return trace ? send(res, 200, { ok: true, trace }) : send(res, 404, { ok: false, error: 'trace not found' });
        }
        if (method === 'GET' && path === 'annotations') return send(res, 200, { ok: true, annotations: await store.listAnnotations() });
        if (method === 'POST' && path === 'annotations') {
          const body = (await readJson(req)) as EvalAnnotation;
          const saved = await store.saveAnnotation(body).catch(async (error: { code?: string; message?: string }) => {
            if (error?.code === 'INVALID_ANNOTATION') throw Object.assign(new Error(error.message), { status: 400 });
            // Langfuse failed after the local write: the label is safe; report the sync problem.
            const local = (await store.listAnnotations()).find(row => row.traceId === body.traceId && row.reviewer === body.reviewer);
            if (local) return { ...local, syncError: error?.message ?? 'sync failed' };
            throw error;
          });
          return send(res, 200, { ok: true, annotation: saved, lastSync: store.lastSync ?? null });
        }
        if (method === 'GET' && path === 'batches') return send(res, 200, { ok: true, batches: await store.listBatches() });
        if (method === 'POST' && path === 'batches') {
          const body = (await readJson(req)) as { size?: number; seed?: number };
          const traces: EvalTraceSummary[] = await store.listTraces();
          const done = new Set((await store.listBatches()).flatMap((batch: EvalReviewBatch) => batch.traceIds));
          const batch: EvalReviewBatch = sampleBatch(traces, { size: Math.min(Math.max(Number(body.size) || 20, 1), 100), exclude: done, ...(Number.isFinite(body.seed) ? { seed: Number(body.seed) } : {}) });
          if (!batch.traceIds.length) return send(res, 409, { ok: false, error: '没有还没进批次的轨迹了' });
          const saved = await store.saveBatch(batch).catch(() => batch);
          return send(res, 200, { ok: true, batch: saved, lastSync: store.lastSync ?? null });
        }
        if (method === 'GET' && path === 'analysis') return send(res, 200, { ok: true, analysis: readAnalysisFiles(join(root, 'eval', 'review-data')) });
        if (method === 'GET' && path === 'patterns') return send(res, 200, { ok: true, patterns: await store.readPatterns() });
        if (method === 'GET' && path === 'export/annotations.jsonl') {
          const rows = (await store.listAnnotations()).map(annotationExportRow);
          return send(res, 200, rows.map(row => JSON.stringify(row)).join('\n') + (rows.length ? '\n' : ''), 'application/x-ndjson; charset=utf-8');
        }
        return send(res, 404, { ok: false, error: 'unknown eval review route' });
      } catch (error) {
        const status = (error as { status?: number })?.status ?? 500;
        return send(res, status, { ok: false, error: (error as Error)?.message ?? String(error) });
      }
    })();
  };
}

export function publicStoreInfo<T extends { location: string }>(info: T, root: string): T {
  return { ...info, location: displayStoreLocation(info.location, root) };
}

export function evalReviewPlugin(): Plugin {
  let store: (EvalReviewStore & { lastSync?: unknown }) | null = null;
  const getStore = () => (store ??= createReviewStore({ env: process.env }) as unknown as EvalReviewStore & { lastSync?: unknown });
  let library: GenLibraryBackend | null = null;
  const getLibrary = () => (library ??= createGenLibraryStore({ env: process.env }) as unknown as GenLibraryBackend);
  return {
    name: 'iris-eval-review',
    apply: 'serve',
    configureServer(server) {
      // gen/* first: the trace API answers 404 for routes it does not know.
      server.middlewares.use(createGenLibraryMiddleware(getLibrary, server.config.root));
      server.middlewares.use(createEvalReviewMiddleware(getStore, server.config.root));
    },
  };
}
